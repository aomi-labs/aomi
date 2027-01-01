// An agent wallet on an EVM network: MetaMask's HybridDeleGator behind a
// proxy. Its owner signs an operation, and anyone may hand that to the
// EntryPoint. Here the owner does, with their own coins for the fee.
//
// Aomi's key acts through messages the owner signed once. Each one names a
// number that NonceEnforcer keeps for the wallet, and ends when it moves on.

const ENTRY_POINT = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";
const DELEGATOR = "0x48dBe696A4D990079e039489bA2053B36E8FFEC4";
const MANAGER = "0xdb9B1e94B5b69Df7e401DDbedE43491141047dB3";
const NUMBERS = "0xDE4f2FAC4B3D87A1d9953Ca5FC09FCa7F366254f";

/** keccak256 of the proxy's code, and where it keeps the address of its own. */
const PROXY_CODE =
  "8678a7d794f76a790255c0db52d6276dc7259cc7a211426bca106e5ebb4b1ddf";
const CODE_PLACE =
  "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";

/** OwnershipTransferred(address indexed from, address indexed to) */
const NEW_OWNER =
  "0x8be0079c531659141344cd1fd0a4f28419497f9722a3daafe3b4186f6b6457e0";
/** UserOperationEvent(bytes32, address indexed sender, address, uint256 nonce, bool success, …) */
const OPERATION_DONE =
  "0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f";

// The first four bytes of each function's keccak256.
const CALL = {
  owner: "0x8da5cb5b", // owner()
  passkeys: "0x1c03010a", // getKeyIdHashesCount()
  execute: "0xe9ae5c53", // execute(bytes32,bytes)
  balanceOf: "0x70a08231", // balanceOf(address)
  symbol: "0x95d89b41", // symbol()
  decimals: "0x313ce567", // decimals()
  transfer: "0xa9059cbb", // transfer(address,uint256)
  currentNonce: "0x2bd4ed21", // currentNonce(address,address)
  incrementNonce: "0xf5743c4c", // incrementNonce(address)
  getNonce: "0x35567e1a", // getNonce(address,uint192)
  handleOps: "0x765e827f", // handleOps(PackedUserOperation[],address)
};

// ------------------------------------------------- how contracts read values

/** One value of 32 bytes: a number or an address. */
const word = (value) => BigInt(value).toString(16).padStart(64, "0");
/** Values side by side. One of no fixed size leaves its place and follows. */
function values(...parts) {
  let [head, tail] = ["", ""];
  for (const part of parts) {
    if (typeof part === "string") head += part;
    else {
      head += word(32 * parts.length + tail.length / 2);
      tail += part.long;
    }
  }
  return head + tail;
}
const struct = (...parts) => ({ long: values(...parts) });
const list = (items) => ({ long: word(items.length) + values(...items) });
const blob = (hex) => {
  const bytes = hex.replace(/^0x/, "");
  const end = Math.ceil(bytes.length / 64) * 64;
  return { long: word(bytes.length / 2) + bytes.padEnd(end, "0") };
};

// -------------------------------------------------------------------- reading

const hexNumber = (value) => `0x${BigInt(value).toString(16)}`;

async function call(chain, to, data) {
  const answer = await ask(chain, "eth_call", [{ to, data }, "latest"]);
  // An address without that function answers with nothing. That is no zero.
  if (answer.length < 66) {
    throw new Problem(`${chain.name} gave no answer for ${to}.`);
  }
  return answer;
}
const number = async (...question) =>
  BigInt((await call(...question)).slice(0, 66));

/** A server for another network would show another wallet. */
async function checkEvm(chain) {
  if (Number(await ask(chain, "eth_chainId")) !== chain.id) {
    throw new Problem(`The server for ${chain.name} is for another network.`);
  }
}

/**
 * The wallets that were ever given to `owner`. The first owner of an app
 * wallet is the user; an agent wallet had another one before.
 */
async function findEvm(chain, owner) {
  const given = await ask(chain, "eth_getLogs", [
    {
      fromBlock: "0x0",
      toBlock: "latest",
      topics: [NEW_OWNER, null, `0x${word(owner)}`],
    },
  ]);
  return given.map((log) => ({
    address: evmAddress(log.address),
    app: BigInt(log.topics[1]) === 0n,
  }));
}

/**
 * What the chain says about `address`: "none" when nothing is there,
 * "unknown" when it is no agent wallet, "foreign" when somebody else owns it,
 * or "ours".
 */
async function readEvm(chain, address, owner) {
  const code = await ask(chain, "eth_getCode", [address, "latest"]);
  if (code === "0x") return { state: "none" };
  const place = [address, CODE_PLACE, "latest"];
  const runs = await ask(chain, "eth_getStorageAt", place);
  if (
    keccak(fromHex(code)) !== PROXY_CODE ||
    BigInt(runs) !== BigInt(DELEGATOR)
  ) {
    return { state: "unknown" };
  }
  const [holder, passkeys, marker] = await Promise.all([
    number(chain, address, CALL.owner),
    number(chain, address, CALL.passkeys),
    readNumber(chain, address),
  ]);
  return holder === BigInt(owner)
    ? { state: "ours", number: marker, others: passkeys > 0n }
    : { state: "foreign" };
}

/** The number that messages for Aomi's key have to name. */
const readNumber = (chain, address) =>
  number(
    chain,
    NUMBERS,
    CALL.currentNonce + values(word(MANAGER), word(address)),
  );

/** In the smallest unit. `token` is empty for the network's own coin. */
const readBalance = async (chain, address, token) =>
  token
    ? number(chain, token, CALL.balanceOf + word(address))
    : BigInt(await ask(chain, "eth_getBalance", [address, "latest"]));

/** What a token calls itself. Anyone can choose any name. */
async function readToken(chain, address) {
  const [name, decimals] = await Promise.all([
    call(chain, address, CALL.symbol),
    number(chain, address, CALL.decimals),
  ]);
  const bytes = fromHex(name);
  const size = Number(BigInt(`0x${toHex(bytes.slice(32, 64)) || "0"}`));
  const symbol = new TextDecoder().decode(bytes.slice(64, 64 + size));
  if (decimals > 36n) throw new Problem("That token can’t be read.");
  return [symbol.slice(0, 16), address, Number(decimals)];
}

// ------------------------------------------------------------ what gets signed

/** Everything `token` pays goes to `to`. Without a token it is the coin. */
const payment = ({ token, to, amount }) =>
  token
    ? {
        target: token,
        value: 0n,
        data: CALL.transfer + values(word(to), word(amount)),
      }
    : { target: to, value: amount, data: "0x" };

/**
 * Moves the wallet's number on. A change that was signed and not used yet
 * names one of the next numbers, so it moves on past those too.
 */
const ending = () =>
  Array.from({ length: 10 }, () => ({
    target: NUMBERS,
    value: 0n,
    data: CALL.incrementNonce + word(MANAGER),
  }));

/**
 * One operation of `wallet` that makes `calls`, all or none of them. It pays
 * nobody: no fee, no paymaster, nothing else to fill in. The network runs it
 * once here, so what it refuses is never signed.
 */
async function operation(chain, wallet, calls) {
  const steps = calls.map(({ target, value, data }) =>
    struct(word(target), word(value), blob(data)),
  );
  // 01 and 31 zero bytes: a list of calls that fails as a whole.
  const callData =
    CALL.execute + values("01".padEnd(64, "0"), blob(values(list(steps))));
  const trial = { from: ENTRY_POINT, to: wallet, data: callData };
  let gas;
  try {
    gas = BigInt(await ask(chain, "eth_estimateGas", [trial]));
  } catch (error) {
    if (!error.refused) throw error;
    throw new Problem(`${chain.name} would refuse this: ${error.refused}`);
  }
  const nonce = await number(
    chain,
    ENTRY_POINT,
    CALL.getNonce + values(word(wallet), word(0)),
  );
  // The low 64 bits count; the rest is a row of its own that never ends here.
  if (nonce >> 64n) throw new Problem(`${chain.name} gave a wrong number.`);
  const [check, run] = [300_000n, gas + gas / 2n + 50_000n];
  return {
    sender: wallet,
    nonce: nonce.toString(),
    initCode: "0x",
    callData,
    accountGasLimits: `0x${word((check << 128n) | run)}`,
    preVerificationGas: "0",
    gasFees: `0x${word(0)}`,
    paymasterAndData: "0x",
  };
}

const fields = (text) =>
  text.split(", ").map((field) => {
    const [type, name] = field.split(" ");
    return { type, name };
  });

/** The operation as the owner's wallet shows and signs it (EIP-712). */
const typedData = (chain, op) => ({
  domain: {
    name: "HybridDeleGator",
    version: "1",
    chainId: chain.id,
    verifyingContract: op.sender,
  },
  primaryType: "PackedUserOperation",
  types: {
    EIP712Domain: fields(
      "string name, string version, uint256 chainId, address verifyingContract",
    ),
    PackedUserOperation: fields(
      "address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, address entryPoint",
    ),
  },
  message: { ...op, entryPoint: ENTRY_POINT },
});

/** The owner's wallet on the right account and the right network. */
async function ready(chain, owner) {
  const { provider, name, address } = owner;
  const request = (method, params) => provider.request({ method, params });
  const [active] = await request("eth_accounts");
  if (!active || BigInt(active) !== BigInt(address)) {
    throw new Problem(`Choose ${address} in ${name} first.`);
  }
  const on = async () => Number(await request("eth_chainId")) === chain.id;
  if (!(await on())) {
    try {
      await request("wallet_switchEthereumChain", [
        { chainId: hexNumber(chain.id) },
      ]);
    } catch {
      // The next line says it, also when the wallet only stayed where it was.
    }
    if (!(await on())) {
      throw new Problem(`Switch ${name} to ${chain.name} first.`);
    }
  }
  return request;
}

/** Without coins for the fee a signature would be of no use. */
async function checkFee(chain, owner) {
  if ((await readBalance(chain, owner.address)) === 0n) {
    throw new Problem(
      `${owner.name} needs some ${chain.coin} on ${chain.name} for the fee.`,
    );
  }
}

/** The owner signs that `wallet` makes `calls`, and nothing is sent yet. */
async function signEvm(chain, owner, wallet, calls) {
  const op = await operation(chain, wallet, calls);
  const request = await ready(chain, owner);
  const signature = await request("eth_signTypedData_v4", [
    owner.address,
    JSON.stringify(typedData(chain, op)),
  ]);
  if (!/^0x[0-9a-fA-F]{130}$/.test(signature)) {
    throw new Problem(`${owner.name} gave a signature the wallet can’t use.`);
  }
  // Some wallets end with 0 or 1 where the contract wants 27 or 28.
  const last = parseInt(signature.slice(-2), 16);
  const end = (last < 27 ? last + 27 : last).toString(16);
  return { ...op, signature: signature.slice(0, -2) + end };
}

/** The owner sends what they signed. Gives back the transaction's hash. */
async function sendEvm(chain, owner, signed) {
  const ops = signed.map((op) =>
    struct(
      word(op.sender),
      word(op.nonce),
      blob(op.initCode),
      blob(op.callData),
      op.accountGasLimits.slice(2),
      word(op.preVerificationGas),
      op.gasFees.slice(2),
      blob(op.paymasterAndData),
      blob(op.signature),
    ),
  );
  const tx = {
    from: owner.address,
    to: ENTRY_POINT,
    data: CALL.handleOps + values(list(ops), word(owner.address)),
  };
  let gas;
  try {
    gas = BigInt(await ask(chain, "eth_estimateGas", [tx]));
  } catch (error) {
    if (!error.refused) throw error;
    throw new Problem(`${chain.name} would refuse this: ${error.refused}`);
  }
  const request = await ready(chain, owner);
  return request("eth_sendTransaction", [
    { ...tx, value: "0x0", gas: hexNumber(gas + gas / 5n) },
  ]);
}

/**
 * Waits until the transaction is in a block, and looks whether every
 * operation in it did what it says: one can fail while the transaction does
 * not.
 */
async function landedEvm(chain, hash, signed) {
  for (let tries = 0; tries < 90; tries++) {
    // Some servers refuse the question until the transaction is in a block.
    const receipt = await ask(chain, "eth_getTransactionReceipt", [hash]).catch(
      () => null,
    );
    if (receipt) {
      const done = signed.every((op) =>
        receipt.logs.some(
          ({ address, topics, data }) =>
            BigInt(address) === BigInt(ENTRY_POINT) &&
            topics[0] === OPERATION_DONE &&
            BigInt(topics[2]) === BigInt(op.sender) &&
            BigInt(`0x${data.slice(66, 130)}`) === 1n,
        ),
      );
      if (!done) throw new Problem(`${chain.name} refused it. Nothing moved.`);
      return;
    }
    await pause(2000);
  }
  throw new Problem(
    `Not in a block on ${chain.name} yet. Close this and read again later.`,
  );
}
