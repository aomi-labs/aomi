// The page an owner uses when Aomi is not there. It has no server and loads
// nothing from anywhere: open the folder from a disk or any static host.
//
// It lists the wallets of this browser and asks them for their address. It
// does not read a chain, and it has nothing to sign: "End access" stays off.

const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const put = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

/** By id: `{ name, icon, connect, address? }`. */
const wallets = new Map();

const say = (text) => {
  document.getElementById("said").textContent = text;
};

function walletRow(id, wallet) {
  const row = put("li");
  row.dataset.wallet = wallet.name;
  // Only pictures that come with the wallet: a link would tell someone.
  if (wallet.icon?.startsWith("data:image/")) {
    const icon = put("img");
    icon.alt = "";
    icon.src = wallet.icon;
    row.append(icon);
  }
  row.append(put("span", "name", wallet.name));
  if (wallet.address) {
    const address = put("span", "quiet address", short(wallet.address));
    address.title = wallet.address;
    row.append(address);
    return row;
  }
  const connect = put("button", "side", "Connect");
  connect.type = "button";
  connect.addEventListener("click", () => void open(id, connect));
  row.append(connect);
  return row;
}

async function open(id, button) {
  const wallet = wallets.get(id);
  button.disabled = true;
  say("");
  try {
    const address = await wallet.connect();
    if (address) wallets.set(id, { ...wallet, address });
    else say(`${wallet.name} gave no account.`);
  } catch {
    say(`${wallet.name} did not connect.`);
  }
  show();
}

function show() {
  document
    .getElementById("wallets")
    .replaceChildren(
      ...(wallets.size
        ? [...wallets].map(([id, wallet]) => walletRow(id, wallet))
        : [put("li", "quiet", "No wallet in this browser.")]),
    );
}

// EVM wallets announce themselves (EIP-6963).
window.addEventListener("eip6963:announceProvider", ({ detail }) => {
  const { info, provider } = detail ?? {};
  if (!info?.uuid || wallets.has(info.uuid)) return;
  wallets.set(info.uuid, {
    name: String(info.name),
    icon: info.icon,
    connect: async () =>
      (await provider.request({ method: "eth_requestAccounts" }))[0],
  });
  show();
});
window.dispatchEvent(new Event("eip6963:requestProvider"));

// Solana wallets register themselves (Wallet Standard).
const register = (...found) => {
  for (const wallet of found) {
    const connect = wallet.features["standard:connect"]?.connect;
    const solana = wallet.chains.some((chain) => chain.startsWith("solana:"));
    const id = `solana:${wallet.name}`;
    if (!solana || !connect || wallets.has(id)) continue;
    wallets.set(id, {
      name: wallet.name,
      icon: wallet.icon,
      connect: async () =>
        (await connect()).accounts.find((account) =>
          account.chains.some((chain) => chain.startsWith("solana:")),
        )?.address,
    });
  }
  show();
  return () => undefined;
};
const api = Object.freeze({ register });
window.addEventListener("wallet-standard:register-wallet", ({ detail }) =>
  detail(api),
);
window.dispatchEvent(
  new CustomEvent("wallet-standard:app-ready", { detail: api }),
);

show();
