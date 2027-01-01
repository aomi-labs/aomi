const messages = {
  session:
    "SVM wallet connection changed. Reconnect the expected account before signing.",
  wallet:
    "SVM wallet failed to sign. Check the connected account and wallet support for this transaction.",
  serialize: "Aomi could not serialize the signed Solana transaction.",
  signature:
    "The SVM wallet returned an unreadable transaction or missing payer signature.",
  signers: "The SVM wallet changed the payer or required signers.",
  blockhash: "The SVM wallet changed the reviewed blockhash.",
  message: "The SVM wallet changed a message that requires an exact signature.",
};

class SigningError extends Error {}

// Wallet adapters wrap provider errors in .error or .cause. Never log the
// exception itself, its message, stack, account or transaction data.
export function signingFailure(stage: keyof typeof messages, error?: unknown) {
  if (error instanceof SigningError) return error;
  const errors: { name?: string; code?: number }[] = [];
  function collect(value: unknown, depth: number) {
    if (!value || typeof value !== "object" || depth > 2) return;
    const { name, code, cause, error } = value as Record<string, unknown>;
    const numericCode =
      typeof code === "string" && /^-?\d{1,9}$/.test(code)
        ? Number(code)
        : code;
    errors.push({
      name:
        typeof name === "string" &&
        /^(?:[A-Za-z]{0,40}Error|DOMException)$/.test(name)
          ? name
          : undefined,
      code:
        typeof numericCode === "number" && Number.isSafeInteger(numericCode)
          ? numericCode
          : undefined,
    });
    collect(error, depth + 1);
    if (cause !== error) collect(cause, depth + 1);
  }
  collect(error, 0);
  console.warn("[Aomi] Solana signing failed", { stage, errors });
  const declined =
    stage === "wallet" && errors.some(({ code }) => code === 4001);
  return new SigningError(
    (declined ? "Solana signing was declined." : messages[stage]) +
      " Nothing was submitted.",
  );
}

export async function requestSignature<T>(
  request: () => Promise<T>,
): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw signingFailure("wallet", error);
  }
}

/** A wallet that signs only the older, smaller Solana transactions. Every page
 * has its own plain words for it. */
export const NO_V1 = "The connected SVM wallet cannot sign v1 transactions.";
export const isTooLargeForWallet = (error: unknown) =>
  error instanceof Error && error.message === NO_V1;
