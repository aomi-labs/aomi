import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

/** What Aomi wrote before the question it asks. A long text stops after a few
 * lines, so the question and its buttons stay in view. */
export function GuidedAdvice({ children }: { children: ReactNode }) {
  const id = useId();
  const text = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    if (open) return;
    const box = text.current!;
    const measure = () => setLong(box.scrollHeight - box.clientHeight > 4);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const resized = new ResizeObserver(measure);
    for (const element of [box, ...box.children]) resized.observe(element);
    return () => resized.disconnect();
  }, [open]);
  return (
    <div className="aomi-guided-advice" data-open={open || undefined}>
      <div ref={text} id={id}>
        {children}
      </div>
      {long && (
        <button
          type="button"
          className="aomi-guided-link"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {open ? "Show less" : "Read more"}
        </button>
      )}
    </div>
  );
}
