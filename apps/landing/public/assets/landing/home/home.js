const motion = document.querySelector("#motion");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
function setPaused(paused) {
  document.body.classList.toggle("paused", paused);
  document.querySelectorAll(".strip").forEach((strip) => {
    strip.setAttribute(
      "aria-label",
      paused ? "Resume scrolling logos" : "Pause scrolling logos",
    );
    strip.setAttribute("aria-disabled", String(reduced.matches));
  });
  motion.textContent = paused ? "▶" : "Ⅱ";
  motion.title = paused ? "Play motion" : "Pause motion";
  motion.setAttribute("aria-label", motion.title);
}
setPaused(reduced.matches);
motion.onclick = () => setPaused(!document.body.classList.contains("paused"));
reduced.onchange = () => setPaused(reduced.matches);

for (const strip of document.querySelectorAll(".strip")) {
  const copy = strip.firstElementChild.cloneNode(true);
  copy.setAttribute("aria-hidden", "true");
  strip.append(copy);
  strip.onclick = () => {
    if (!reduced.matches) motion.click();
  };
}

const copy = document.querySelector("#copy");
let reset;
for (const group of document.querySelectorAll(".tabs")) {
  group.onclick = ({ target }) => {
    if (!target.matches("button")) return;
    for (const button of group.children) {
      button.setAttribute("aria-pressed", String(button === target));
      document.getElementById(button.getAttribute("aria-controls")).hidden =
        button !== target;
    }
    copy.textContent = "Copy";
  };
}

const dialog = document.querySelector("dialog");
const install = document.querySelector("#install");
document.querySelector("#start").onclick = () => {
  dialog.prepend(install);
  dialog.showModal();
};
dialog.onclose = () => document.querySelector(".pool").append(install);

copy.onclick = async () => {
  const command = document.querySelector(".command code:not([hidden])");
  try {
    await navigator.clipboard.writeText(command.textContent);
    copy.textContent = "Copied";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(command);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    copy.textContent = "Copy manually";
  }
  clearTimeout(reset);
  reset = setTimeout(() => (copy.textContent = "Copy"), 2500);
};
