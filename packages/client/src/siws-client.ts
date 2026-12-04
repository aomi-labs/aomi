import type {
  BetterAuthClientPlugin,
  BetterFetchOption,
  BetterFetchResponse,
} from "better-auth/client";
import type { SvmCluster } from "./wallet-utils";

export interface SiwsNonceRequest {
  walletAddress: string;
  chainId?: SvmCluster;
  intent?: "sign-in" | "link";
}
export interface SiwsNonceResponse {
  nonce: string;
  domain: string;
  uri: string;
}
export interface SiwsVerifyRequest extends SiwsNonceRequest {
  message: string;
  signature: string;
  walletApp?: string;
}
export type SiwsVerifyResponse = {
  success: true;
  user: { id: string; walletAddress: string; chainId: SvmCluster };
} & ({ token: string; user_id: string } | { status: "noop" | "linked" });

type AuthFetch = Parameters<
  NonNullable<BetterAuthClientPlugin["getActions"]>
>[0];

type SiwsError = { code?: string; message?: string };
type SiwsFetchOptions<Body, Response> = BetterFetchOption<
  Partial<Body>,
  Record<string, unknown>,
  undefined,
  Response
>;

type SiwsResult<Response, Options extends { throw?: boolean }> = Promise<
  BetterFetchResponse<
    Response,
    SiwsError,
    Options["throw"] extends true ? true : false
  >
>;

// Named so declaration emit references it instead of inlining BetterFetch's
// option type, whose union order varies between builds.
type SiwsAction<Body, Response> = <
  Options extends SiwsFetchOptions<Body, Response> = {},
>(
  request: Body & { fetchOptions?: Options },
  fetchOptions?: Options,
) => SiwsResult<Response, Options>;

type AomiSiwsClient = {
  readonly id: "aomi-siws";
  readonly pathMethods: {
    readonly "/siws/nonce": "POST";
    readonly "/siws/verify": "POST";
  };
  readonly getActions: ($fetch: AuthFetch) => {
    siws: {
      nonce: SiwsAction<SiwsNonceRequest, SiwsNonceResponse>;
      verify: SiwsAction<SiwsVerifyRequest, SiwsVerifyResponse>;
    };
  };
};

// Match BetterAuth's route proxy: embedded options override the second argument,
// and fetchOptions belongs to the transport, never the JSON request body.
function siwsAction<Body extends object, Response>(
  $fetch: AuthFetch,
  path: string,
): SiwsAction<Body, Response> {
  return <Options extends SiwsFetchOptions<Body, Response> = {}>(
    request: Body & { fetchOptions?: Options },
    fetchOptions?: Options,
  ) => {
    const { fetchOptions: embeddedOptions, ...body } = request;
    const options = { ...fetchOptions, ...embeddedOptions };
    return $fetch<Response, SiwsError>(path, {
      ...options,
      method: "POST",
      body: { ...body, ...options.body },
    }) as SiwsResult<Response, Options>;
  };
}

export function aomiSiwsClient(): AomiSiwsClient {
  return {
    id: "aomi-siws",
    pathMethods: { "/siws/nonce": "POST", "/siws/verify": "POST" },
    getActions: ($fetch: AuthFetch) => ({
      siws: {
        nonce: siwsAction<SiwsNonceRequest, SiwsNonceResponse>(
          $fetch,
          "/siws/nonce",
        ),
        verify: siwsAction<SiwsVerifyRequest, SiwsVerifyResponse>(
          $fetch,
          "/siws/verify",
        ),
      },
    }),
  } satisfies BetterAuthClientPlugin;
}
