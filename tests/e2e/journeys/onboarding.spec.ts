import type { UserInputActionRequest } from "../../../packages/client/src/agent/types";
import type { EventBody } from "../fake-backend/protocol";
import type { Page } from "@playwright/test";
import { test as base, expect } from "../journey-fixture";
import { WidgetPage } from "../pom/widget";
import { signOutThroughUi } from "../browser-contract-helpers";
import { fixtureKeys } from "../fixture-wallets";
import { installBrowserWallet, walletChoice } from "../hosted-wallet-fixture";
import { holdingsRead } from "../fake-backend/scenarios";

const suggestions = [
  ["Markets", "ETH −3.21%", "What’s behind the recent move in ETH?"],
  ["Savings", "USDC +0.01%", "Where could I earn yield on idle USDC?"],
  ["Staking", "SOL +2.16%", "How does staking SOL work?"],
  ["Wallets", "BTC +0.57%", "How can I track a BTC wallet?"],
  ["Trading", "BNB +1.25%", "What affects the cost of swapping BNB?"],
  ["Risk", "USDT −0.01%", "What should I check before lending USDT?"],
].map(([topic, quote, label]) => ({
  label: label!,
  prompt: label!,
  topic,
  context: quote + " · 24h",
  source: "CoinGecko · 14:32 UTC",
}));

/** What tapping a card sends: the question, then what the card shows. */
const sent = (card: (typeof suggestions)[number] & { url?: string }) =>
  [
    card.prompt,
    ...(card.url ? [`Story: “${card.label}” ${card.url}`] : []),
    `Figure: ${card.context} · ${card.source}`,
  ].join("\n\n");

function declineCookies() {
  if (window.self !== window.top) return;
  localStorage.setItem("aomi-cookie-consent", "declined");
}

const test = base.extend({
  widget: async ({ page, agent: _agent }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(declineCookies);
    await page.route("**/api/onboarding*", async (route) => {
      await route.fulfill({
        json: {
          headline: "What’s on your mind this week?",
          suggestions,
          generatedAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 900_000).toISOString(),
        },
      });
    });
    // The agent fixture signs a guest in, so this browser is a known one.
    await page.goto("/start?show=1");
    const widget = new WidgetPage(page);
    await widget.ready();
    await at(page, 0);
    await use(widget);
    expect(errors).toEqual([]);
  },
});

async function showStory(
  widget: WidgetPage,
  card: (typeof suggestions)[number],
) {
  const { page } = widget;
  await page.route("**/api/onboarding*", (route) =>
    route.fulfill({
      json: {
        suggestions: [card],
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
      },
    }),
  );
  await page.reload();
  await widget.ready();
}

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

// Only pace proof captures. All assertions use the same readiness checks in CI.
async function hold(page: Page, ms = 1300) {
  if (process.env.ONBOARDING_CAPTURE === "1") await page.waitForTimeout(ms);
}

async function at(page: Page, index: number, total = index + 1) {
  const viewport = page.locator("[data-page][data-pages]");
  await expect(viewport).toHaveAttribute("data-page", String(index));
  await expect(viewport).toHaveAttribute("data-pages", String(total));
  await hold(page);
}

// Only request the bare browser fixture. The agent fixture seeds a guest cookie.
test("a new browser gets onboarding at / and /start until it leaves", async ({
  page,
}) => {
  await page.context().clearCookies();
  expect(
    await (await page.request.get("/api/auth/get-session")).json(),
  ).toBeNull();
  await page.addInitScript(declineCookies);
  await page.route("**/api/onboarding*", (route) =>
    route.fulfill({ status: 503 }),
  );
  const paged = page.locator("[data-page][data-pages]");
  await page.goto("/");
  await expect(page).toHaveURL(/\/start$/);
  await at(page, 0);
  const left = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/start"),
  );
  await button(page, "New chat").click();
  await expect(page).toHaveURL(/\/$/);
  await left;
  await page.reload();
  await expect(button(page, "Open Library")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(paged).toHaveCount(0);

  // Leave first: a response still on its way would mark the browser again.
  await page.goto("about:blank");
  await page.context().clearCookies();
  await page.goto("/?utm_source=x");
  await expect(page).toHaveURL(/\/start\?utm_source=x$/);
  await at(page, 0);
  await expect(button(page, "Sign in")).toBeVisible();
  // Use Edge's real guest bootstrap and its account-scoped fake upstream.
  const widget = new WidgetPage(page);
  const guest = page.waitForResponse(
    async (response) =>
      new URL(response.url()).pathname === "/v1/account" &&
      response.ok() &&
      (await response.json()).guest === true,
  );
  await widget.sendAndSettle("First", "Controlled reply for First");
  await guest;
  await expect(page).toHaveURL(/\/chat\/.+\?utm_source=x&onboarding=1$/);
  const chat = page.url();
  await widget.sendAndSettle("Second", "Controlled reply for Second");
  await expect(page).toHaveURL(chat);
  await at(page, 2);
  await button(page, "New chat").click();
  await expect(page).toHaveURL(/\/\?utm_source=x$/);
  await expect(paged).toHaveCount(0);
  await page.context().clearCookies({ name: /session_token/ });
  await page.goto("/start?utm_source=y");
  await expect(page).toHaveURL(/\/\?utm_source=y$/);
  await expect(paged).toHaveCount(0);
});

test("onboarding opens once for a visitor who connects a wallet but never signs", async ({
  page,
  portal,
}) => {
  await page.context().clearCookies();
  await page.addInitScript(declineCookies);
  await page.route("**/api/onboarding*", (route) =>
    route.fulfill({ status: 503 }),
  );
  await installBrowserWallet(page, {
    family: "evm",
    pageOrigin: portal,
    evmPrivateKeys: fixtureKeys.evm,
    rejectSignatures: true,
  });
  const marked = () =>
    page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/start"),
    );
  await page.goto("/");
  await expect(page).toHaveURL(/\/start$/);
  await at(page, 0);
  const opened = marked();
  await button(page, "Sign in").click();
  await opened;
  await page.getByRole("dialog").getByTestId(walletChoice.evm).click();
  await expect(button(page, "Sign message")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  // The new wallet doesn't end the onboarding they are in.
  await expect(page).toHaveURL(/\/start$/);
  await at(page, 0);
  await page.goto("/");
  await expect(button(page, "Open Library")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);

  // A browser from before the mark existed has only the wallet.
  await page.goto("about:blank");
  await page.context().clearCookies();
  const returned = marked();
  await page.goto("/?utm_source=x");
  await returned;
  await expect(page).toHaveURL(/\/\?utm_source=x$/);
  await expect(button(page, "Open Library")).toBeVisible();
  await page.goto("/start");
  await expect(page).toHaveURL(/\/$/);
});

test("turning the stories keeps the same guest, selecting one and following up advance once", async ({
  widget,
  agent,
  page,
}) => {
  const headline = page.locator(".aomi-guided-headline");
  const pick = page.locator(".aomi-guided-act");
  await expect(headline).toHaveText(suggestions[0]!.label);
  await expect(page.locator(".aomi-guided-meta")).toContainText(
    "ETH −3.21% · 24h",
  );
  await expect(button(page, "Sign in")).toBeVisible();
  const stories = suggestions.map(({ prompt }) => prompt);
  for (const story of suggestions) {
    await expect(headline).toHaveText(story.label);
    await expect(pick).toHaveText(story.prompt);
    // The Portal's own questions can stand between two stories.
    let asked = story.prompt;
    do {
      await pick.press("ArrowRight");
      await expect(pick).not.toHaveText(asked);
      asked = await pick.innerText();
    } while (!stories.includes(asked));
  }
  await expect(headline).toHaveText(suggestions[0]!.label);
  await expect(pick).toBeVisible();
  expect(agent.starts()).toHaveLength(0);
  await hold(page);
  const label = await headline.innerText();
  const prompt = sent(suggestions.find((s) => s.label === label)!);
  agent.replies.set(
    prompt,
    "Here is an example.\n\n{{prompt:Compare options}}",
  );
  await pick.click();
  await at(page, 1);
  await page.locator("body").press("ArrowLeft");
  await at(page, 0, 2);
  await page.locator("body").press("ArrowRight");
  await at(page, 1);
  await button(page, "Compare options").click();
  await expect(
    widget.replies.filter({ hasText: "Fake reply: Compare options" }),
  ).toBeVisible();
  await at(page, 2);
  expect(agent.starts().map((s) => s.message)).toEqual([
    prompt,
    "Compare options",
  ]);
  expect(agent.starts().map((s) => s.userState?.ext?.onboarding)).toEqual([
    true,
    true,
  ]);
  expect(agent.sessions()).toHaveLength(1);
  await page.goto("/");
  await widget.ready();
  await widget.sendAndSettle("Plain chat");
  expect(agent.starts().at(-1)?.userState?.ext?.onboarding).not.toBe(true);
});

test("the first view travels only in the guest’s visible message", async ({
  widget,
  agent,
  page,
}) => {
  const story = {
    ...suggestions[0]!,
    prompt: "Where does ETH go next?",
    url: "https://news.example/eth",
  };
  const card = {
    ...story,
    askView: true,
    prompt: story.prompt + " Ask my view first, then help me decide.",
  };
  await showStory(widget, card);
  await button(page, story.label + ". " + story.prompt).click();
  await expect(button(page, "Bearish")).toBeVisible();
  expect(agent.starts()).toHaveLength(0);
  await button(page, "Bearish").click();
  await expect.poll(() => agent.starts().length).toBe(1);
  const [turn] = agent.starts();
  expect(turn!.message).toBe(sent(story) + "\n\nMy view: Bearish");
  expect(turn!.userState?.ext?.onboarding).toBe(true);
  expect(turn!.userState?.ext).not.toHaveProperty("askView");
});

test("interactive price chart, allocation and route use the chat renderers", async ({
  widget,
  agent,
  page,
}) => {
  agent.replies.set(
    "Show ETH prices",
    `~~~chart line usd asset:ETH
2026-12-01 | 2810
2026-12-02 | 2910
2026-12-03 | 2870
2026-12-04 | 2940
~~~

Example prices.`,
  );
  await widget.submit("Show ETH prices");
  const slider = widget.replies.getByRole("slider");
  await expect(slider).toBeVisible();
  await hold(page);
  await expect(
    page.locator('[data-scene="result"] figure[data-reply-chart="line"]'),
  ).toBeInViewport();
  await slider.press("Home");
  await expect(slider).toHaveAttribute("aria-valuetext", /2,810/);
  await at(page, 1);

  agent.replies.set(
    "Break down my holdings",
    `~~~chart pie usd
asset:ETH | 7500
asset:USDC | 2500
~~~

Example allocation.`,
  );
  await widget.submit("Break down my holdings");
  const slice = widget.replies
    .getByRole("listitem")
    .filter({ hasText: "USDC" });
  await expect(slice).toContainText("25%");
  await hold(page);
  await expect(slice).toBeInViewport();
  await widget.activate(slice);
  await expect(slice).toHaveAttribute("data-active", "true");
  await at(page, 2);
  if (await page.evaluate(() => matchMedia("(hover:hover)").matches)) {
    await slice.getByText(/^USDC$/i).hover();
    await hold(page, 1800);
  }
  await page.keyboard.press("Escape");

  agent.replies.set(
    "Explain the swap",
    `~~~mermaid
flowchart LR
A["{{asset:USDC}}"] -->|Swap| B["{{asset:USDT}}"]
~~~

Illustrative swap only.`,
  );
  await widget.submit("Explain the swap");
  await expect(
    widget.replies.getByLabel("Illustrative flow").locator("[data-flow-node]"),
  ).toHaveCount(2);
  await at(page, 3);
  await expect(widget.replies.getByLabel("Illustrative flow")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("a tool update and a three-field question advance only when the answer is submitted", async ({
  widget,
  agent,
  page,
}) => {
  await widget.submit("[wallets] Compare lending options");
  await expect(widget.stop).toBeVisible();
  await at(page, 1);
  const id = agent.sessions()[0]!.id;
  const request: UserInputActionRequest = {
    type: "user_input",
    kind: "form",
    call_id: "preferences",
    title: "Preferences",
    fields: [
      {
        name: "chain",
        label: "Which network?",
        field_type: "select",
        required: true,
        options: [
          { id: "base", label: "Base" },
          { id: "arbitrum", label: "Arbitrum" },
        ],
      },
      {
        name: "term",
        label: "When will you withdraw?",
        field_type: "select",
        required: true,
        options: [
          { id: "flexible", label: "Anytime" },
          { id: "later", label: "Next year" },
        ],
      },
      {
        name: "zone",
        label: "Which time zone?",
        description: "The summary runs at 9:00 in this time zone.",
        field_type: "text",
        placeholder: "Type a time zone, like CET",
        required: true,
      },
    ],
  };
  agent.appendTurnEvents(id, [
    { ...holdingsRead, type: "tool_complete", result: {} },
    ...ask(request, "ask-preferences"),
  ]);
  await button(page, "Base").click();
  await hold(page);
  await button(page, "Next").click();
  await button(page, "Anytime").click();
  await at(page, 1);
  expect(agent.requestsSince(0, "chat.action")).toHaveLength(0);
  await button(page, "Next").click();
  // A typed answer has one button, and the cursor is already in the input.
  await expect(button(page, "Continue")).toHaveCount(0);
  await expect(widget.stop).toBeVisible();
  if (test.info().project.name !== "mobile")
    await expect(widget.input).toBeFocused();
  await widget.input.pressSequentially("CET");
  await expect(widget.stop).toHaveCount(0);
  await hold(page);
  await button(page, "Submit answer").click();
  await expect(
    widget.replies.filter({ hasText: "Thanks, I have your preferences." }),
  ).toBeVisible();
  await at(page, 2);
  expect(agent.requestsSince(0, "chat.action")).toHaveLength(1);
  expect(agent.starts()).toHaveLength(1);
  expect(agent.events(id)).toContainEqual(
    expect.objectContaining({
      type: "action",
      result: {
        status: "user_input",
        value: { chain: "base", term: "flexible", zone: "CET" },
      },
    }),
  );
});

test("guests can go past five turns, revisit history and restore the active thread", async ({
  widget,
  agent,
  page,
  guestOwner,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [i, prompt] of [
    "Show ETH",
    "Compare SOL",
    "What about BTC?",
    "Compare fees",
    "Change to Base",
    "Explain bridging",
  ].entries()) {
    await widget.sendAndSettle(prompt);
    await at(page, i + 1);
  }
  // One exchange to a page, and the keys step through them.
  await expect(widget.replies).toHaveCount(1);
  await widget.input.blur();
  await page.locator("body").press("ArrowLeft");
  await at(page, 5, 7);
  await expect(
    widget.replies.filter({ hasText: "Fake reply: Change to Base" }),
  ).toBeInViewport();
  // The icons lie on the blue like those of the latest answer.
  await widget.replies.hover();
  const icons = page.locator(".aui-assistant-action-bar-root");
  await expect(icons).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(icons).toHaveCSS("border-top-width", "0px");
  await button(page, "Continue").click();
  await at(page, 6);
  await expect(button(page, "Continue")).toHaveCount(0);
  await expect(button(page, "Sign up to continue")).toBeVisible();
  await page.reload();
  await widget.ready();
  await guestOwner.assertOwnerAfterReload();
  await at(page, 6);
  await expect(
    widget.replies.filter({ hasText: "Fake reply: Explain bridging" }),
  ).toBeInViewport();
  expect(agent.sessions()).toHaveLength(1);
  expect(agent.starts()).toHaveLength(6);
});

/** An `ask_user` pause as the backend sends it. */
function ask(
  request: UserInputActionRequest,
  id = request.call_id,
): EventBody[] {
  return [
    {
      type: "message",
      sender: "agent",
      content: "",
      tool_call_id: request.call_id,
      tool_name: "ask_user",
      tool_arguments: {},
      tool_result: ["ask_user", JSON.stringify(request)],
    },
    {
      type: "action",
      id,
      revision: 1,
      state: "pending",
      request,
      result: null,
      created_at: Math.floor(Date.now() / 1000),
      expires_at: null,
    },
    { type: "turn_state_changed", state: "awaiting_action" },
  ];
}

function question(
  id: string,
  label: string,
  options: readonly (readonly [string, string, string?])[],
) {
  return ask({
    type: "user_input",
    kind: "form",
    call_id: id,
    title: "Your view",
    fields: [
      {
        name: "answer",
        label,
        field_type: "select",
        required: true,
        options: options.map(([id, label, description]) => ({
          id,
          label,
          ...(description && { description }),
        })),
      },
    ],
  });
}

test("a guest can explore a card, ask for help and open sign-in from a plain reply", async ({
  widget,
  agent,
  page,
}) => {
  const card = {
    ...suggestions[0]!,
    prompt: "[wallets] Dip or drop?",
    url: "https://news.example/eth",
  };
  await page.unroute("**/api/onboarding*");
  await showStory(widget, card);

  const views = [
    ["dip", "A dip", "$2,810 now"],
    ["drop", "More to fall", "−3.21% today"],
    ["help", "Help me decide"],
  ] as const;
  agent.afterAnswer.set("view", [
    { type: "message", sender: "agent", content: "Both sides, with sources." },
    ...question("view-again", "Dip or drop?", views),
  ]);
  agent.afterAnswer.set(
    "view-again",
    question("size", "How much?", [
      ["10", "$10"],
      ["25", "$25"],
      ["help", "Help me decide"],
    ]),
  );
  agent.afterAnswer.set("size", [
    {
      type: "message",
      sender: "agent",
      content:
        "For a $17.35 sale, fees matter. Sign in to check your balance before deciding.\n\n{{offer_sign_in}}",
    },
    { type: "turn_state_changed", state: "complete" },
  ]);

  const story = page.getByRole("link", {
    name: `Read the story: ${card.label}`,
  });
  await expect(story).toBeVisible();
  await expect(story).toHaveAttribute("href", card.url);
  // The card sends what it shows, and nothing the visitor cannot see.
  await button(page, `${card.label}. ${card.prompt}`).click();
  await expect(widget.stop).toBeVisible();
  expect(agent.starts().map(({ message }) => message)).toEqual([sent(card)]);
  const thread = agent.sessions()[0]!.id;
  agent.appendTurnEvents(thread, question("view", "Dip or drop?", views));

  await button(page, "Help me decide").click();
  await button(page, "Continue").click();
  await expect(widget.messageList).toContainText("Both sides, with sources.");
  await page.getByRole("button", { name: /^More to fall/ }).click();
  await button(page, "Continue").click();
  await expect(page.getByRole("button", { name: /^\$25/ })).toBeVisible();
  await page
    .getByPlaceholder("Or write your own answer…")
    .or(page.getByRole("textbox").last())
    .first()
    .fill("$17.35");
  await button(page, "Continue").click();
  const reply = "For a $17.35 sale, fees matter.";
  await expect(widget.messageList).toContainText(reply);
  await expect(widget.messageList).not.toContainText("{{offer_sign_in}}");
  await hold(page);
  expect(
    agent
      .events(thread)
      .flatMap((event) =>
        event.type === "action" && event.result ? [event.result] : [],
      ),
  ).toEqual([
    { status: "user_input", value: { answer: "help" } },
    { status: "user_input", value: { answer: "drop" } },
    { status: "user_input", value: { answer: { reply: "$17.35" } } },
  ]);

  // Opening the picker sends and prepares nothing.
  const before = agent.log.length;
  await button(page, "Sign up to continue").click();
  const picker = page.getByRole("dialog", { name: "Sign in to Aomi" });
  await expect(picker).toBeVisible();
  await expect(picker).not.toContainText("$17.35");
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(widget.messageList).toContainText(reply);
  await expect(button(page, "Sign up to continue")).toHaveCount(1);
  await button(page, "Keep exploring").click();
  await expect(button(page, "Back to home")).toBeVisible();
  expect(agent.requestsSince(before, "chat.start")).toHaveLength(0);
  expect(agent.requestsSince(before, "chat.action")).toHaveLength(0);
  expect(agent.sessions().map(({ id }) => id)).toEqual([thread]);
  await hold(page);
});

for (const waiting of [false, true])
  test(`another question ${waiting ? "leaves the pending one unanswered" : "never joins the running turn"}`, async ({
    widget,
    agent,
    page,
  }) => {
    await widget.submit("[wallets] Dip or drop?");
    await expect(widget.stop).toBeVisible();
    const thread = agent.sessions()[0]!.id;
    if (waiting) {
      agent.appendTurnEvents(
        thread,
        question("view", "Which way?", [
          ["dip", "A dip"],
          ["drop", "More to fall"],
        ]),
      );
      await expect(button(page, "Skip")).toBeVisible();
    }
    await at(page, 1);
    await widget.input.click();
    const other = suggestions[1]!.prompt;
    await button(page, other).click();
    await expect(widget.input).toHaveText(other);
    const mark = agent.mark();
    await button(page, "Send message").click();
    await expect(
      widget.replies.filter({
        hasText: `Fake reply: ${other}`,
      }),
    ).toBeVisible();
    await at(page, 2);
    await expect(button(page, "Skip")).toHaveCount(0);
    expect(
      agent
        .requestsSince(mark)
        .map(({ route }) => route)
        .filter((route) => /^chat\.(start|interrupt|action)$/.test(route)),
    ).toEqual(["chat.interrupt", "chat.start"]);
    const [first] = agent
      .events(thread)
      .flatMap((event) => (event.turn_id ? [event.turn_id] : []));
    const old = agent.events(thread).filter((e) => e.turn_id === first);
    expect(
      old.filter((e) => e.type === "message" && e.sender === "user"),
    ).toHaveLength(1);
    expect(old.at(-1)).toMatchObject({ state: "interrupted" });
    expect(agent.starts()).toHaveLength(2);
  });

for (const waiting of [true, false])
  test(`a new page ${waiting ? "ends the question left waiting and sends" : "says why it can’t send while another turn works"}`, async ({
    widget,
    agent,
    page,
  }) => {
    await widget.submit("[wallets] Dip or drop?");
    await expect(widget.stop).toBeVisible();
    const thread = agent.sessions()[0]!.id;
    if (waiting)
      agent.appendTurnEvents(
        thread,
        question("view", "Which way?", [["dip", "A dip"]]),
      );
    // Like the service, refuse a guest's second open turn.
    await page.route("**/v1/agent/chat", (route) =>
      agent.requestsSince(0, "chat.interrupt").length
        ? route.fallback()
        : route.fulfill({
            status: 409,
            json: {
              error: {
                code: "session_busy",
                message: "another run from this caller is still going",
              },
            },
          }),
    );
    const history = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith(`/chat/${thread}`),
    );
    await page.goto("/start?show=1");
    await widget.ready();
    await history;
    await widget.submit("How does staking SOL work?");
    if (waiting) {
      await expect(widget.replies).toContainText(
        "Fake reply: How does staking SOL work?",
      );
      expect(agent.requestsSince(0, "chat.interrupt")).toHaveLength(1);
      return;
    }
    const refusal = page.getByRole("alert").filter({
      hasText: "not sent because another question is still open",
    });
    await expect(refusal).toBeVisible();
    // Toasts close after 6 s; this line must outlast that.
    await page.waitForTimeout(7_000);
    await expect(refusal).toBeVisible();
    await expect(widget.input).toHaveText("How does staking SOL work?");
    expect(agent.requestsSince(0, "chat.interrupt")).toHaveLength(0);
  });

for (const [width, height] of [
  [1440, 850],
  [1366, 768],
  [390, 844],
] as const)
  test(`a waiting question fits above the message box at ${width}x${height}`, async ({
    widget,
    agent,
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await widget.submit("[wallets] Dip or drop?");
    await expect(widget.stop).toBeVisible();
    agent.appendTurnEvents(agent.sessions()[0]!.id, [
      {
        type: "message",
        sender: "agent",
        message_key: "note",
        content: "I will compare the last week first.",
      },
      ...question("view", "Is this a dip, or more to fall?", [
        ["dip", "A dip", "$2,810 now"],
        ["drop", "More to fall", "−3.21% today"],
        ["flat", "It stays where it is", "+0.02% this hour"],
      ]),
    ]);
    const head = widget.trace.getByRole("button", { name: "Working time" });
    await expect(head).toContainText("Waiting for your input");
    await expect(head).toHaveAttribute("aria-expanded", "false");
    const box = await page
      .getByTestId("aomi-composer")
      .evaluate((node) => node.getBoundingClientRect().top);
    for (const name of [
      /^A dip/,
      /^More to fall/,
      /^It stays/,
      "Help me decide",
      "Skip",
      "Continue",
    ]) {
      const choice = page.getByRole("button", { name });
      await expect(choice).toBeInViewport({ ratio: 1 });
      expect(
        await choice.evaluate((node) => node.getBoundingClientRect().bottom),
      ).toBeLessThanOrEqual(box);
    }
    await head.click();
    await expect(head).toHaveAttribute("aria-expanded", "true");
    await head.click();
    await page.getByRole("button", { name: /^It stays/ }).click();
    await button(page, "Continue").click();
    await expect(button(page, "Skip")).toHaveCount(0);
  });

const invitation = "Sign in to connect a wallet.\n\n{{offer_sign_in}}";

test("q04 BTC funding draws on replay and one guest tap starts one read", async ({
  page,
  widget,
  agent,
  guestOwner,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  // [wallets] holds the fake turn open for appendTurnEvents. No wallet is installed.
  const prompt = "[wallets] Everyone is shorting BTC. Are they right?";
  await widget.submit(prompt);
  await expect(widget.stop).toBeVisible();
  const thread = agent.sessions()[0]!.id;
  // Fixed q04 readings, in the host's displayed percent units.
  const points = ["-0.0022", "-0.0031", "-0.004"].map((value, i) => ({
    id: `t_149ba69207#/funding/${i}/fundingRate`,
    reading: {
      subject: "BTC",
      metric: "funding_rate",
      unit: "pct",
      value,
      asOf: `2026-12-30T${10 + i}:00:00.000Z`,
      source: "hyperliquid_funding:t_149ba69207",
      basis: "read" as const,
    },
  }));
  const headline = "Crowded shorts do not prove BTC is headed lower";
  agent.appendTurnEvents(thread, [
    { ...holdingsRead, type: "tool_complete", result: {} },
    {
      type: "message",
      sender: "agent",
      message_key: "funding-answer",
      content:
        "Short positioning is a sentiment indicator—not proof of direction.",
      onboarding: {
        facts: [
          {
            text: "Shorts are crowded while BTC has fallen only slightly, so positioning is not confirmation of a breakdown",
          },
          {
            text: "Negative funding means shorts are paying longs, increasing the risk of a squeeze if selling stalls",
          },
        ],
        evidence: Object.fromEntries(
          points.map(({ id, reading }) => [id, reading]),
        ),
        visual: {
          relation: "series",
          event: "funding",
          refs: { points: points.map(({ id }) => id) },
        },
        result: {
          status: "partial",
          headline,
          action: {
            kind: "inspect",
            target: "conversation",
            gate: "guest",
            label: "Recheck the funding",
          },
        },
      },
    },
    { type: "turn_state_changed", state: "complete" },
  ]);

  const result = page.locator('[data-guided-result="partial"]');
  const chart = result.locator('[data-picture="blades"]').getByRole("img");
  const checkPicture = async () => {
    await at(page, 1);
    await expect(result.getByRole("heading", { name: headline })).toBeVisible();
    await expect(chart).toBeInViewport();
    await expect(chart).toHaveAccessibleName(
      /BTC · funding rate: 3 readings .*−0\.004%/,
    );
    await expect
      .poll(() =>
        chart.evaluate((room) => {
          // The last canvas holds the artwork, separate from the sky.
          const art = document.querySelector<HTMLCanvasElement>(
            ".aomi-guided-canvas canvas:last-child",
          );
          if (!art || !art.width || !art.height) return false;
          const box = art.getBoundingClientRect();
          const area = room.getBoundingClientRect();
          if (!box.width || !box.height || !area.width || !area.height)
            return false;
          const x = art.width / box.width;
          const y = art.height / box.height;
          const pixels = art
            .getContext("2d")!
            .getImageData(
              (area.left - box.left) * x,
              (area.top - box.top) * y,
              area.width * x,
              area.height * y,
            );
          return pixels.data.some((v, i) => i % 4 === 3 && v > 0);
        }),
      )
      .toBe(true);
  };
  await checkPicture();
  await page.reload();
  await widget.ready();
  await guestOwner.assertOwnerAfterReload();
  await checkPicture();
  await result.getByText("View readings").click();
  const rows = result.locator('[data-event="funding"] [data-role="point"]');
  await expect(rows).toHaveCount(points.length);
  for (const [i, { reading }] of points.entries()) {
    await expect(rows.nth(i)).toContainText(
      reading.value.replace("-", "−") + "%",
    );
    await expect(rows.nth(i).locator("time")).toHaveAttribute(
      "datetime",
      reading.asOf,
    );
  }
  expect(agent.starts()).toHaveLength(1);
  const mark = agent.mark();
  await button(page, "Recheck the funding").click();
  await at(page, 2);
  await expect(widget.stop).toBeHidden();
  expect(agent.starts().map(({ message }) => message)).toEqual([
    prompt,
    "Recheck what you can verify for my original question. Read only. Ask before changing my goal. Don’t prepare, sign or submit anything.",
  ]);
  expect(agent.starts()[1]?.userState?.ext?.onboardingContinue).toBe(true);
  expect(agent.requestsSince(mark, "chat.start")).toHaveLength(1);
  expect(agent.requestsSince(0, "chat.action")).toHaveLength(0);
  expect(agent.sessions().map(({ id }) => id)).toEqual([thread]);
});

/** A request that a button sent shows the button's words, and only copies. */
async function expectRequestLabel(widget: WidgetPage, label: string) {
  const message = widget.userMessages.last();
  await expect(message).toHaveText(label);
  await message.hover();
  await expect(
    message.getByRole("button", { name: "Copy message" }),
  ).toBeVisible();
  await expect(message.getByRole("button", { name: "Edit" })).toHaveCount(0);
}

async function openAndCancelLoanCheck(
  page: Page,
  widget: WidgetPage,
  agent: import("../fake-backend/backend").FakeAgentBackend,
) {
  await widget.submit("[wallets] Check my loans");
  await expect(widget.stop).toBeVisible();
  const thread = agent.sessions()[0]!.id;
  agent.appendTurnEvents(thread, [
    { ...holdingsRead, type: "tool_complete", result: {} },
    {
      type: "message",
      sender: "agent",
      message_key: "loan-answer",
      content: "Check balances before deciding how much to repay.",
      onboarding: {
        facts: [
          { text: "Loan balances depend on the wallet." },
          { text: "Interest changes over time." },
        ],
        result: {
          status: "partial",
          headline: "Check your outstanding balance",
          action: {
            kind: "inspect",
            target: "loans",
            gate: "sign_in",
            label: "Sign in to continue",
          },
        },
      },
    },
    { type: "turn_state_changed", state: "complete" },
  ]);
  const check = button(page, "Sign in and check my loans");
  const dialog = page.getByRole("dialog", { name: "Sign in to Aomi" });
  await check.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText("Read only");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(agent.starts()).toHaveLength(1);
  return { check, dialog, thread };
}

test("a guest can cancel a loan check and open regular sign-in without a read", async ({
  page,
  widget,
  agent,
}) => {
  const { check, dialog, thread } = await openAndCancelLoanCheck(
    page,
    widget,
    agent,
  );
  const before = agent.log.length;
  await button(page, "Sign in").click();
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText("Read only: check my loans");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.reload();
  await widget.ready();
  await expect(check).toBeVisible();
  expect(agent.requestsSince(before, "chat.start")).toHaveLength(0);
  expect(agent.requestsSince(before, "chat.action")).toHaveLength(0);
  expect(agent.sessions().map((session) => session.id)).toEqual([thread]);
});

test("sign in and check my loans runs exactly one read in this thread", async ({
  page,
  portal,
  widget,
  agent,
}) => {
  await installBrowserWallet(page, {
    family: "evm",
    pageOrigin: portal,
    evmPrivateKeys: [fixtureKeys.evm[0]!],
  });
  await page.reload();
  await widget.ready();
  const { check, dialog, thread } = await openAndCancelLoanCheck(
    page,
    widget,
    agent,
  );
  await check.click();
  await dialog.getByRole("button", { name: /^MetaMask\b/ }).click();
  await expect.poll(() => agent.starts().length).toBe(2);
  const read = agent.starts()[1]!;
  expect(read.message).toContain("Read only: check my loans");
  expect(read.userState?.ext?.onboardingContinue).toBe(true);
  expect(read.userState?.ext?.onboarding).not.toBe(true);
  expect(agent.sessions().map((session) => session.id)).toEqual([thread]);
  await expectRequestLabel(widget, "Sign in and check my loans");
  await page.reload();
  await widget.ready();
  await expect(widget.userMessages).toHaveCount(2);
  await expectRequestLabel(widget, "Sign in and check my loans");
  expect(agent.starts()).toHaveLength(2);
});

test("a connected guest can reopen Sign up to continue, recover from a wallet conflict and keep the same thread", async ({
  page,
  portal,
  widget,
  agent,
}) => {
  const options = {
    family: "evm" as const,
    pageOrigin: portal,
    evmPrivateKeys: fixtureKeys.evm,
    rejectSignatures: true,
  };
  const wallet = await installBrowserWallet(page, options);
  await page.reload();
  await widget.ready();
  await at(page, 0);
  agent.replies.set("Connect my wallet", invitation);
  await widget.submit("Connect my wallet");
  await at(page, 1);
  const thread = agent.sessions()[0]!.id;
  const signup = widget.replies.getByRole("button", {
    name: "Sign up to continue",
    exact: true,
  });
  const dialog = page.getByRole("dialog");
  const metamask = dialog.getByTestId(walletChoice.evm);

  // Declining the signature leaves MetaMask connected to the guest.
  await signup.click();
  await metamask.click();
  await expect(button(page, "Sign message")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  options.rejectSignatures = false;
  await page.route(
    "**/api/auth/siwe/verify",
    (route) =>
      route.fulfill({ status: 409, json: { message: "identity_conflict" } }),
    { times: 1 },
  );
  await signup.click();
  await expect(metamask).toBeVisible();
  await hold(page, 2000);
  expect(wallet.signatureCount).toBe(0);
  await metamask.click();
  const conflict = dialog.getByRole("alert");
  await expect(conflict).toContainText(/choose another wallet/i);
  await expect(conflict).not.toContainText("identity_conflict");
  expect(wallet.signatureCount).toBe(1);
  await wallet.switchAccount(1);
  const verify = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === "/api/auth/siwe/verify" &&
      r.request().method() === "POST",
  );
  await hold(page);
  await expect(
    page.getByRole("dialog", { name: "Sign in to Aomi" }),
  ).toBeVisible();
  await metamask.click();
  const response = await verify;
  expect(response.status()).toBe(200);
  expect((await response.json()).user.walletAddress.toLowerCase()).toBe(
    wallet.addresses[1]!.toLowerCase(),
  );
  expect(wallet.signatureCount).toBe(2);
  await expect(page.locator("[data-page][data-pages]")).toHaveCount(0);
  await expect(widget.userMessages).toHaveText("Connect my wallet");
  await expect(widget.replies).not.toContainText("{{offer_sign_in}}");
  await hold(page);
  const resume = widget.replies.getByRole("button", {
    name: "Continue",
    exact: true,
  });
  await expect(resume).toBeVisible();
  expect(agent.starts()).toHaveLength(1);
  await resume.click();
  await expect.poll(() => agent.starts().length).toBe(2);
  expect(agent.starts()[1]?.message).toContain("Read only:");
  expect(agent.starts()[1]?.userState?.ext?.onboardingContinue).toBe(true);
  expect(agent.starts()[1]?.message).not.toContain("Connect my wallet");
  await hold(page);
  expect(agent.sessions().map(({ id }) => id)).toEqual([thread]);
  expect(agent.starts()).toHaveLength(2);
  expect(agent.starts()[1]?.userState?.ext?.onboarding).not.toBe(true);
  await expect(widget.userMessages).toHaveCount(2);
  await expectRequestLabel(widget, "Continue");
  await page.reload();
  await widget.ready();
  await expect(widget.userMessages).toHaveCount(2);
  await expectRequestLabel(widget, "Continue");
  // Close to our request, but a person wrote it.
  const own = "Continue from my last question. Read only: check my balances.";
  agent.replies.set(own, "Checked.");
  await widget.submit(own);
  await expect(widget.replies.last()).toContainText("Checked.");
  await expect(widget.userMessages.last()).toHaveText(own);
  await widget.userMessages.last().hover();
  await expect(
    widget.userMessages.last().getByRole("button", { name: "Edit" }),
  ).toBeVisible();
  expect(agent.starts()).toHaveLength(3);

  // The account menu is in the desktop sidebar. Watch a second tab without
  // focusing or reloading it, so only a session invalidation can update it.
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    const other = await page.context().newPage();
    try {
      await other.route("**/api/onboarding*", (route) =>
        route.fulfill({ status: 503 }),
      );
      await other.goto(portal + "/start");
      await expect(button(other, "Open account menu")).toBeVisible();
      await page.bringToFront();
      await signOutThroughUi(page);
      for (const tab of [page, other]) {
        await expect(tab).toHaveURL(portal + "/");
        await expect(tab.locator("[data-page][data-pages]")).toHaveCount(0);
      }
      expect(agent.starts()).toHaveLength(3);
    } finally {
      await other.close();
    }
  }
});

for (const family of ["evm", "svm"] as const)
  test(`a guest can sign in with an ${family} wallet while a question is open, or cancel and keep it`, async ({
    page,
    portal,
    widget,
    agent,
  }) => {
    // The visitor turns the first message down.
    const options = {
      family,
      pageOrigin: portal,
      evmPrivateKeys: [fixtureKeys.evm[0]!],
      svmSecretKey: fixtureKeys.svm,
      rejectSignatures: true,
    };
    const wallet = await installBrowserWallet(page, options);
    await page.reload();
    await widget.ready();
    await widget.submit("[wallets] Dip or drop?");
    await expect(widget.stop).toBeVisible();
    const thread = agent.sessions()[0]!.id;
    agent.appendTurnEvents(
      thread,
      question("view", "Which way?", [
        ["dip", "A dip"],
        ["drop", "More to fall"],
      ]),
    );
    const answer = button(page, "A dip");
    await expect(answer).toBeVisible();
    const mark = agent.mark();
    const dialog = page.getByRole("dialog");
    await button(page, "Sign in").click();
    await dialog.getByTestId(walletChoice[family]).click();
    await expect(
      dialog.getByRole("button", { name: "Sign message" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(answer).toBeEnabled();
    expect(wallet.signatureCount).toBe(0);
    expect(agent.requestsSince(mark, "chat.interrupt")).toHaveLength(0);

    options.rejectSignatures = false;
    await button(page, "Sign in").click();
    await dialog.getByRole("button", { name: "Sign message" }).click();
    await expect(page.locator("[data-page][data-pages]")).toHaveCount(0);
    await expect(dialog).toBeHidden();
    expect(wallet.signatureCount).toBe(1);
    await expect
      .poll(() => agent.requestsSince(mark, "chat.interrupt").length)
      .toBe(1);
    await expect(button(page, "Skip")).toHaveCount(0);
    await expect(widget.userMessages).toHaveText("[wallets] Dip or drop?");
    await widget.sendAndSettle("And now?");
    expect(agent.sessions().map(({ id }) => id)).toEqual([thread]);
    expect(agent.requestsSince(mark, "chat.action")).toHaveLength(0);
  });

test("a guest allowance refusal offers authentication without retrying the rejected turn", async ({
  page,
  widget,
  agent,
}) => {
  let attempts = 0;
  await page.route("**/v1/agent/chat", async (route) => {
    attempts++;
    await route.fulfill({
      status: 429,
      json: {
        error: {
          code: "guest_allowance_exhausted",
          message: "Guest allowance exhausted",
        },
      },
    });
  });
  await widget.submit("Show another asset");
  const notice = page
    .getByRole("status")
    .filter({ hasText: "Your free allowance can’t cover the next step." });
  await expect(notice).toBeVisible();
  await hold(page);
  await notice.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Sign in to Aomi" }),
  ).toBeVisible();
  await hold(page);
  expect(agent.starts()).toHaveLength(0);
  expect(attempts).toBe(1);
});

test("long replies scroll inside the exchange and preserve the composer", async ({
  widget,
  agent,
  page,
}) => {
  const prompt = "List my recent transfers";
  agent.replies.set(
    prompt,
    Array.from(
      { length: 60 },
      (_, i) => `- Sample transfer ${i + 1} on Base`,
    ).join("\n"),
  );
  await widget.submit(prompt);
  await expect(widget.replies).toContainText("Sample transfer 60");
  await at(page, 1);
  const viewport = widget.messageList;
  await expect
    .poll(() =>
      viewport.evaluate((node) => node.scrollHeight - node.clientHeight),
    )
    .toBeGreaterThan(150);
  await widget.input.fill("Unsent follow-up");
  await viewport.evaluate((node) => {
    node.scrollTop = 150;
  });
  await expect
    .poll(() => viewport.evaluate((node) => node.scrollTop))
    .toBe(150);
  await expect(widget.input).toBeInViewport();
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    const session = await page.context().newCDPSession(page);
    const swipe = async (from: number, to: number) => {
      // Wait until the viewport is back under the finger after navigation.
      const y = await viewport.evaluate(async (node) => {
        await Promise.allSettled(node.getAnimations().map((a) => a.finished));
        return node.getBoundingClientRect().top + 36;
      });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: from, y }],
      });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: to, y: y + 1 }],
      });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    };
    await swipe(75, 285);
    await at(page, 0, 2);
    await swipe(285, 75);
    await at(page, 1);
    await session.detach();
  }
  await expect(widget.input).toHaveText("Unsent follow-up");
  expect(agent.starts()).toHaveLength(1);
});

test("guided result and guest exit", async ({ widget, agent, page }, info) => {
  const question = "[wallets] Bearish on XRP, $5 without leverage";
  const headline = "Check your existing XRP exposure";
  const risk =
    "The quoted market tracks a different outcome, so its price says little about what your own XRP would do over the same few weeks.";
  const follow = "See XRP price";
  await widget.submit(question);
  await expect(widget.stop).toBeVisible();
  agent.appendTurnEvents(agent.sessions()[0]!.id, [
    { ...holdingsRead, type: "tool_complete", result: {} },
    {
      type: "message",
      sender: "agent",
      message_key: "exposure-answer",
      content: `Source and time for this example.\n\n{{prompt:${follow}}}`,
      onboarding: {
        facts: [
          { text: "No matching market was verified for $5." },
          { text: risk },
        ],
        result: {
          status: "partial",
          headline,
          action: {
            kind: "inspect",
            target: "conversation",
            gate: "sign_in",
            label: "Sign in to continue",
          },
        },
      },
    },
    { type: "turn_state_changed", state: "complete" },
  ]);
  await at(page, 1);
  const result = page.locator('[data-guided-result="partial"]');
  await expect(result.getByRole("heading", { name: headline })).toBeVisible();
  await expect(result.getByText(risk)).toBeVisible();
  await expect(button(page, "Sign up to continue")).toBeVisible();
  await expect(button(page, "Retry")).toHaveCount(0);
  for (const [width, height] of [
    [1366, 768],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    const signIn = button(page, "Sign up to continue");
    // No scrolling first: a long answer must not push it out of view.
    await expect(signIn).toBeInViewport({ ratio: 1 });
    const box = await page.getByTestId("aomi-composer").boundingBox();
    const placed = await signIn.boundingBox();
    expect(placed!.y + placed!.height).toBeLessThanOrEqual(box!.y);
    if (width < 500) {
      // It has a place of its own there and lies on none of the words.
      const words = await widget.messageList.boundingBox();
      expect(placed!.y).toBeGreaterThanOrEqual(words!.y + words!.height);
    }
    await expect
      .poll(() =>
        result.evaluate((node) => {
          // The result spans the stage beyond the inset chat column.
          const { left, right } = node.getBoundingClientRect();
          return Math.max(
            node.scrollWidth - node.clientWidth,
            -left,
            right - document.documentElement.clientWidth,
          );
        }),
      )
      .toBeLessThanOrEqual(1);
    if (process.env.ONBOARDING_CAPTURE === "1")
      await page.screenshot({ path: info.outputPath(`partial-${width}.png`) });
  }
  await result.getByText("View details and sources").click();
  await expect(
    result.getByText("Source and time for this example."),
  ).toBeVisible();
  await button(page, "Keep exploring").click();
  await expect(button(page, follow)).toBeVisible();
  await button(page, "Back to home").click();
  await at(page, 0, 2);
  await button(page, "Latest").click();
  await at(page, 1);
  await expect(button(page, "Sign up to continue")).toHaveCount(0);
  expect(agent.starts().map((s) => s.message)).toEqual([question]);
});

test("a guest can carry the question on in their own agent", async ({
  widget,
  agent,
  page,
}) => {
  const card = suggestions[0]!;
  await button(page, `${card.label}. ${card.label}`).click();
  const open = button(page, "Use Aomi in your agent");
  await expect(open).toBeVisible();
  const before = agent.log.length;
  await open.click();
  const drawer = page.getByRole("dialog", { name: "Use Aomi in your agent" });
  await expect(drawer.getByRole("tab", { name: "Claude" })).toBeFocused();
  // The story and figure on the card stay behind.
  await expect(
    drawer.getByText(`Ask Aomi: ${card.prompt}`, { exact: true }),
  ).toBeVisible();
  for (const name of ["ChatGPT", "Cursor", "Grok", "Hermes", "Another agent"]) {
    await drawer.getByRole("tab", { name }).click();
    expect(
      await drawer.evaluate((node) => node.scrollWidth - node.clientWidth),
    ).toBe(0);
  }
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(open).toBeFocused();
  expect(agent.requestsSince(before, "chat.start")).toHaveLength(0);
});

test("a result's next step is in view on a laptop", async ({
  widget,
  agent,
  page,
}) => {
  const question = "Where will BTC's price go after the ETF outflows?";
  const story = {
    ...suggestions[0]!,
    label: "Bitcoin (BTC) ETF Outflows Hit $7.3B in 2026, a First Losing Year",
    prompt: question + " Ask my view first, then help me decide.",
    // [wallets] holds the fake turn open for appendTurnEvents.
    url: "https://news.example/btc#[wallets]",
    askView: true,
  };
  await showStory(widget, story);
  await button(page, story.label + ". " + question).click();
  await button(page, "Bullish").click();
  await expect(widget.stop).toBeVisible();
  agent.appendTurnEvents(agent.sessions()[0]!.id, [
    { ...holdingsRead, type: "tool_complete", result: {} },
    {
      type: "message",
      sender: "agent",
      message_key: "laptop-answer",
      content: "Source and time for this example.",
      onboarding: {
        facts: [
          {
            text: "Recent price strength contrasts with a difficult year for ETF flows.",
          },
          {
            text: "Improving flows could support a recovery, but they do not guarantee one.",
          },
        ],
        result: {
          status: "found",
          // Three lines at every size here.
          headline:
            "Cautiously bullish on Bitcoin, with fund flows still a risk",
          action: {
            kind: "explore",
            target: "conversation",
            gate: "guest",
            label: "Explore alternatives",
          },
        },
        visual: { relation: "single", refs: { value: "price" } },
        evidence: {
          price: {
            subject: "coingecko:bitcoin",
            metric: "price",
            value: "50961",
            unit: "usd",
            basis: "read",
            source: "defillama_prices",
            asOf: "2026-12-31T08:58:07.000Z",
          },
        },
      },
    },
    { type: "turn_state_changed", state: "complete" },
  ]);
  const next = button(page, "Sign up to continue");
  await expect(next).toBeVisible();
  for (const [width, height] of [
    [1366, 768],
    [1280, 720],
    [1440, 780],
  ] as const) {
    await page.setViewportSize({ width, height });
    // No scrolling first.
    await expect(next).toBeInViewport({ ratio: 1 });
  }
  // On a phone the picture leaves room for the whole headline.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("heading", { name: /^Cautiously bullish/ }),
  ).toBeInViewport({ ratio: 1 });
});

test("the opening scene moves with the guest's motion preference", async ({
  widget,
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const scene = page.locator(".aomi-guided-canvas canvas").last();
  await expect(scene).toBeVisible();
  await expect(page.locator(".aomi-guided-act")).toHaveText(
    suggestions[0]!.prompt,
  );
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // The dial rests once it is in place. The sky behind it is what moves.
  const frames = () =>
    scene.evaluate(async (canvas: HTMLCanvasElement) => {
      const probe = document.createElement("canvas");
      probe.width = 180;
      probe.height = 80;
      const ctx = probe.getContext("2d")!;
      const layers = [...canvas.parentElement!.querySelectorAll("canvas")];
      // WebGL keeps its picture only until the end of the frame.
      const frame = (shown: HTMLCanvasElement[]) =>
        new Promise<Uint8ClampedArray>((resolve) =>
          requestAnimationFrame(() => {
            ctx.clearRect(0, 0, probe.width, probe.height);
            for (const layer of shown)
              ctx.drawImage(layer, 0, 0, probe.width, probe.height);
            resolve(ctx.getImageData(0, 0, probe.width, probe.height).data);
          }),
        );
      const art = await frame([canvas]);
      const a = await frame(layers);
      await new Promise((resolve) => setTimeout(resolve, 600));
      const b = await frame(layers);
      return {
        painted: art.some((value, i) => i % 4 === 3 && value > 0),
        moving: a.some((value, i) => value !== b[i]),
      };
    });
  await expect.poll(frames).toEqual({ painted: true, moving: true });
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(widget.input).toBeInViewport();
    await expect(scene).toBeInViewport();
    await expect
      .poll(() => scene.evaluate((node) => node.clientWidth))
      .toBeGreaterThanOrEqual(width - 2);
    if (process.env.ONBOARDING_CAPTURE === "1") {
      await hold(page);
      await page.screenshot({ path: info.outputPath("sky-" + width + ".png") });
    }
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(frames).toEqual({ painted: true, moving: false });
});
