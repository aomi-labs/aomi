/**
 * Telegram alerts: one setting for the account, sent by the environment's
 * official Aomi bot for every workflow. Not a connection's setting, and it
 * grants no wallet access.
 */
import type { AomiNotifications, AomiSubscription } from "./scheduled";
import { accountRequest } from "./graph";
import { asRecord, stringValue } from "../internal/record";
import {
  AomiWalletError,
  walletRequest,
  type RequestResponse,
} from "./wallets";

/** `approvals` also says when a workflow stops watching. */
export type AomiAlertLevel = "all" | "approvals" | "off";

export type AomiAlerts = {
  /** This environment has an official bot. Without one, offer no alerts. */
  available: boolean;
  /** The bot's name, without `@`. */
  bot_username: string | null;
  /** Stable official bot key, including before the owner connects. */
  connection_key?: string | null;
  /** The person pressed Start in the bot and confirmed the account. */
  connected: boolean;
  /** The last message got through. */
  reachable: boolean;
  level: AomiAlertLevel;
  /** Where each wallet's requests are approved once connected. */
  wallets: AomiAlertWallet[];
};

export type AomiAlertWallet = {
  id: string;
  name: string;
  address: string | null;
  approve_in: "telegram" | "aomi";
};

const ALERTS = "/v1/account/alerts";

/** Portal sessions only. */
export class AccountAlertsTransport {
  constructor(private readonly requestResponse: RequestResponse) {}

  /** A server without alerts reads as one without an official bot. */
  async get(options: { signal?: AbortSignal } = {}): Promise<AomiAlerts> {
    try {
      return parseAlerts(
        await walletRequest(this.requestResponse, "GET", ALERTS, options),
      );
    } catch (error) {
      if (error instanceof AomiWalletError && error.status === 404)
        return parseAlerts(null);
      throw error;
    }
  }

  async setLevel(level: AomiAlertLevel): Promise<AomiAlerts> {
    return parseAlerts(
      await walletRequest(this.requestResponse, "PATCH", ALERTS, {
        body: { level },
      }),
    );
  }
}

function parseAlerts(value: unknown): AomiAlerts {
  const record = asRecord(value);
  const level = record?.level;
  return {
    available: record?.available === true,
    bot_username: stringValue(record?.bot_username)?.replace(/^@/, "") || null,
    connection_key: stringValue(record?.connection_key) || null,
    connected: record?.connected === true,
    reachable: record?.reachable !== false,
    level: level === "all" || level === "approvals" ? level : "off",
    wallets: (Array.isArray(record?.wallets) ? record.wallets : []).flatMap(
      (item: unknown) => {
        const wallet = asRecord(item);
        const id = stringValue(wallet?.id);
        const name = stringValue(wallet?.name);
        if (!id || !name) return [];
        return {
          id,
          name,
          address: stringValue(wallet?.address) || null,
          approve_in: wallet?.approve_in === "telegram" ? "telegram" : "aomi",
        } as const;
      },
    ),
  };
}

const NOTIFICATIONS = "/v1/account/notifications";

/** Delivery preferences only. Wallet approvals use connection permissions. */
export class AccountNotificationsTransport {
  constructor(private readonly request: RequestResponse) {}

  get(options: { signal?: AbortSignal } = {}): Promise<AomiNotifications> {
    return accountRequest(this.request, NOTIFICATIONS, options);
  }

  setLevel({
    workflow_id,
    connection_key,
    level,
  }: AomiSubscription): Promise<AomiNotifications> {
    return accountRequest(this.request, NOTIFICATIONS, {
      method: "PATCH",
      body: JSON.stringify({ workflow_id, connection_key, level }),
    });
  }
}
