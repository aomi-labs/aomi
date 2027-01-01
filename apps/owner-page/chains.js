// The networks this page reads, with a public server and the tokens it looks
// for. Every token was read on its network: symbol, address, decimals. A token
// that is missing here can be added on the page by its address.

/** The same contracts stand at the same address on all of these. */
const EVM_CHAINS = [
  {
    id: 1,
    name: "Ethereum",
    coin: "ETH",
    server: "https://ethereum-rpc.publicnode.com",
    tokens: [
      ["USDC", "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", 6],
      ["aEthUSDC", "0x98C23E9d8f34FEFb1B7BD6a91B7FF122F4e16F5c", 6],
      ["USDT", "0xdAC17F958D2ee523a2206206994597C13D831ec7", 6],
      ["aEthUSDT", "0x23878914EFE38d27C4D67Ab83ed1b93A74D4086a", 6],
      ["DAI", "0x6B175474E89094C44Da98b954EedeAC495271d0F", 18],
      ["aEthDAI", "0x018008bfb33d285247A21d44E50697654f754e63", 18],
      ["WETH", "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", 18],
      ["aEthWETH", "0x4d5F47FA6A74757f35C14fD3a6Ef8E3C9BC514E8", 18],
      ["wstETH", "0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0", 18],
      ["aEthwstETH", "0x0B925eD163218f6662a35e0f0371Ac234f9E9371", 18],
      ["WBTC", "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", 8],
      ["aEthWBTC", "0x5Ee5bf7ae06D1Be5997A1A72006FE6C607eC6DE8", 8],
      ["cbBTC", "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", 8],
      ["aEthcbBTC", "0x5c647cE0Ae10658ec44FA4E11A51c96e94efd1Dd", 8],
      ["EURC", "0x1aBaEA1f7C830bD89Acc67eC4af516284b1bC33c", 6],
      ["aEthEURC", "0xAA6e91C82942aeAE040303Bf96c15a6dBcB82CA0", 6],
    ],
  },
  {
    id: 8453,
    name: "Base",
    coin: "ETH",
    server: "https://base-rpc.publicnode.com",
    tokens: [
      ["USDC", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", 6],
      ["aBasUSDC", "0x4e65fE4DbA92790696d040ac24Aa414708F5c0AB", 6],
      ["WETH", "0x4200000000000000000000000000000000000006", 18],
      ["aBasWETH", "0xD4a0e0b9149BCee3C920d2E00b5dE09138fd8bb7", 18],
      ["wstETH", "0xc1CBa3fCea344f92D9239c08C0568f6F2F0ee452", 18],
      ["aBaswstETH", "0x99CBC45ea5bb7eF3a5BC08FB1B7E56bB2442Ef0D", 18],
      ["cbBTC", "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", 8],
      ["aBascbBTC", "0xBdb9300b7CDE636d9cD4AFF00f6F009fFBBc8EE6", 8],
      ["EURC", "0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42", 6],
      ["aBasEURC", "0x90DA57E0A6C0d166Bf15764E03b83745Dc90025B", 6],
    ],
  },
  {
    id: 42161,
    name: "Arbitrum",
    coin: "ETH",
    server: "https://arbitrum-one-rpc.publicnode.com",
    tokens: [
      ["USDC", "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", 6],
      ["aArbUSDCn", "0x724dc807b04555b71ed48a6896b6F41593b8C637", 6],
      ["USDC.e", "0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8", 6],
      ["aArbUSDC", "0x625E7708f30cA75bfd92586e17077590C60eb4cD", 6],
      ["USDT0", "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9", 6],
      ["aArbUSDT", "0x6ab707Aca953eDAeFBc4fD23bA73294241490620", 6],
      ["DAI", "0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1", 18],
      ["aArbDAI", "0x82E64f49Ed5EC1bC6e43DAD4FC8Af9bb3A2312EE", 18],
      ["WETH", "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1", 18],
      ["aArbWETH", "0xe50fA9b3c56FfB159cB0FCA61F5c9D750e8128c8", 18],
      ["wstETH", "0x5979D7b546E38E414F7E9822514be443A4800529", 18],
      ["aArbwstETH", "0x513c7E3a9c69cA3e22550eF58AC1C0088e918FFf", 18],
      ["WBTC", "0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f", 8],
      ["aArbWBTC", "0x078f358208685046a11C85e8ad32895DED33A249", 8],
    ],
  },
  {
    id: 10,
    name: "Optimism",
    coin: "ETH",
    server: "https://optimism-rpc.publicnode.com",
    tokens: [
      ["USDC", "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85", 6],
      ["aOptUSDCn", "0x38d693cE1dF5AaDF7bC62595A37D667aD57922e5", 6],
      ["USDC.e", "0x7F5c764cBc14f9669B88837ca1490cCa17c31607", 6],
      ["aOptUSDC", "0x625E7708f30cA75bfd92586e17077590C60eb4cD", 6],
      ["USDT", "0x94b008aA00579c1307B0EF2c499aD98a8ce58e58", 6],
      ["aOptUSDT", "0x6ab707Aca953eDAeFBc4fD23bA73294241490620", 6],
      ["DAI", "0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1", 18],
      ["aOptDAI", "0x82E64f49Ed5EC1bC6e43DAD4FC8Af9bb3A2312EE", 18],
      ["WETH", "0x4200000000000000000000000000000000000006", 18],
      ["aOptWETH", "0xe50fA9b3c56FfB159cB0FCA61F5c9D750e8128c8", 18],
      ["wstETH", "0x1F32b1c2345538c0c6f582fCB022739c4A194Ebb", 18],
      ["aOptwstETH", "0xc45A479877e1e9Dfe9FcD4056c699575a1045dAA", 18],
      ["WBTC", "0x68f180fcCe6836688e9084f035309E29Bf0A2095", 8],
      ["aOptWBTC", "0x078f358208685046a11C85e8ad32895DED33A249", 8],
    ],
  },
  {
    id: 137,
    name: "Polygon",
    coin: "POL",
    server: "https://polygon-bor-rpc.publicnode.com",
    tokens: [
      ["USDC", "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", 6],
      ["aPolUSDCn", "0xA4D94019934D8333Ef880ABFFbF2FDd611C762BD", 6],
      ["USDC.e", "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174", 6],
      ["aPolUSDC", "0x625E7708f30cA75bfd92586e17077590C60eb4cD", 6],
      ["USDT0", "0xc2132D05D31c914a87C6611C10748AEb04B58e8F", 6],
      ["aPolUSDT", "0x6ab707Aca953eDAeFBc4fD23bA73294241490620", 6],
      ["DAI", "0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063", 18],
      ["aPolDAI", "0x82E64f49Ed5EC1bC6e43DAD4FC8Af9bb3A2312EE", 18],
      ["WETH", "0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619", 18],
      ["aPolWETH", "0xe50fA9b3c56FfB159cB0FCA61F5c9D750e8128c8", 18],
      ["WBTC", "0x1BFD67037B42Cf73acF2047067bd4F2C47D9BfD6", 8],
      ["aPolWBTC", "0x078f358208685046a11C85e8ad32895DED33A249", 8],
      ["WPOL", "0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270", 18],
      ["aPolWMATIC", "0x6d80113e533a2C0fe82EaBD35f1875DcEA89Ea97", 18],
    ],
  },
  {
    id: 56,
    name: "BNB Chain",
    coin: "BNB",
    server: "https://bsc-rpc.publicnode.com",
    tokens: [
      ["USDC", "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", 18],
      ["aBnbUSDC", "0x00901a076785e0906d1028c7d6372d247bec7d61", 18],
      ["USDT", "0x55d398326f99059fF775485246999027B3197955", 18],
      ["aBnbUSDT", "0xa9251ca9DE909CB71783723713B21E4233fbf1B1", 18],
      ["ETH", "0x2170Ed0880ac9A755fd29B2688956BD959F933F8", 18],
      ["aBnbETH", "0x2E94171493fAbE316b6205f1585779C887771E2F", 18],
      ["BTCB", "0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c", 18],
      ["aBnbBTCB", "0x56a7ddc4e848EbF43845854205ad71D5D5F72d3D", 18],
      ["WBNB", "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c", 18],
      ["aBnbWBNB", "0x9B00a09492a626678E5A3009982191586C444Df9", 18],
    ],
  },
  {
    id: 43114,
    name: "Avalanche",
    coin: "AVAX",
    server: "https://avalanche-c-chain-rpc.publicnode.com",
    tokens: [
      ["USDC", "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E", 6],
      ["aAvaUSDC", "0x625E7708f30cA75bfd92586e17077590C60eb4cD", 6],
      ["USDT", "0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7", 6],
      ["aAvaUSDT", "0x6ab707Aca953eDAeFBc4fD23bA73294241490620", 6],
      ["WETH.e", "0x49D5c2BdFfac6CE2BFdB6640F4F80f226bc10bAB", 18],
      ["aAvaWETH", "0xe50fA9b3c56FfB159cB0FCA61F5c9D750e8128c8", 18],
      ["BTC.b", "0x152b9d0FdC40C096757F570A51E494bd4b943E50", 8],
      ["aAvaBTC.b", "0x8ffDf2DE812095b1D19CB146E4c004587C0A0692", 8],
      ["WAVAX", "0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7", 18],
      ["aAvaWAVAX", "0x6d80113e533a2C0fe82EaBD35f1875DcEA89Ea97", 18],
      ["EURC", "0xC891EB4cbdEFf6e073e859e987815Ed1505c2ACD", 6],
      ["aAvaEURC", "0x8a9FdE6925a839F6B1932d16B36aC026F8d3FbdB", 6],
    ],
  },
  {
    id: 4663,
    name: "Robinhood Chain",
    coin: "ETH",
    server: "https://rpc.mainnet.chain.robinhood.com",
    tokens: [],
  },
  {
    id: 143,
    name: "Monad",
    coin: "MON",
    server: "https://rpc.monad.xyz",
    tokens: [["USDC", "0x754704Bc059F8C67012fEd69BC8A327a5aafb603", 6]],
  },
  {
    id: 4326,
    name: "MegaETH",
    coin: "ETH",
    server: "https://mainnet.megaeth.com/rpc",
    tokens: [
      ["USDm", "0xFAfDdbb3FC7688494971a79cc65DCa3EF82079E7", 18],
      ["aMegUSDm", "0x5dF82810CB4B8f3e0Da3c031cCc9208ee9cF9500", 18],
      ["USDT0", "0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb", 6],
      ["aMegUSDT0", "0xE2283E01a667b512c340f19B499d86fbc885D5Ef", 6],
      ["WETH", "0x4200000000000000000000000000000000000006", 18],
      ["aMegWETH", "0xa31E6b433382062e8A1dA41485f7b234D97c3f4d", 18],
      ["BTC.b", "0xB0F70C0bD6FD87dbEb7C10dC692a2a6106817072", 8],
      ["aMegBTCb", "0x0889d59eA7178ee5B71DA01949a5cB42aaFBe337", 8],
    ],
  },
  {
    id: 5042,
    name: "Arc",
    coin: "USDC",
    server: "https://rpc.mainnet.arc.io",
    tokens: [],
  },
];

const SOLANA = {
  id: "solana",
  name: "Solana",
  coin: "SOL",
  server: "https://solana-rpc.publicnode.com",
  tokens: [
    ["USDC", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"],
    ["USDT", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"],
    ["WSOL", "So11111111111111111111111111111111111111112"],
    ["JitoSOL", "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn"],
    ["cbBTC", "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij"],
    ["JUP", "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN"],
    ["PYUSD", "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo"],
  ],
};

// ------------------------------------------------ the server for each network

const OWN_SERVERS = "own-servers";

/** What the owner typed under "Use my own": network id to address. */
function ownServers() {
  try {
    return JSON.parse(localStorage.getItem(OWN_SERVERS)) ?? {};
  } catch {
    return {};
  }
}

/** A server this page may ask: https, or one on this computer. */
function serverAddress(text) {
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const here = ["localhost", "127.0.0.1"].includes(url.hostname);
  return url.protocol === "https:" || (url.protocol === "http:" && here)
    ? url.href
    : null;
}

const serverOf = (chain) =>
  serverAddress(ownServers()[chain.id] ?? "") ?? chain.server;

// index.html lets the page ask any https server, because it can't know yours.
// This second rule is added before anything else runs. It leaves only the
// servers in use, and a page can never take such a rule back.
const rule = document.createElement("meta");
rule.httpEquiv = "Content-Security-Policy";
rule.content = `connect-src ${[...EVM_CHAINS, SOLANA]
  .map((chain) => new URL(serverOf(chain)).origin)
  .join(" ")}`;
document.head.append(rule);
