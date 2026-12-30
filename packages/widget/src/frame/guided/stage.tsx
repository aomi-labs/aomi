import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createGuidedCanvas, StageCanvas, type GuidedScene } from "./canvas";
import { bareDial } from "./dial";

type GuidedStageProps = {
  children: ReactNode;
  scene: GuidedScene;
};

const useBeforePaint =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

/** The blue page: sky, grain, lines and one pearl on one canvas that lives as
 * long as the stage. Keep the same stage from page to page and the pearl
 * travels between them. The canvas covers the whole .aomi-guided-page. */
export function GuidedStage({ children, scene }: GuidedStageProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [canvas] = useState(() => createGuidedCanvas({ sky: true }));
  useBeforePaint(() => {
    const stage = ref.current!;
    const root = stage.closest<HTMLElement>(".aomi-guided-page")!;
    const measure = () => {
      stage.style.setProperty("--guided-width", `${root.clientWidth}px`);
      stage.style.setProperty("--guided-height", `${root.clientHeight}px`);
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(root);
    const stop = canvas.attach(root);
    return () => {
      resized.disconnect();
      stop();
    };
  }, [canvas]);
  useBeforePaint(() => {
    canvas.setScene(scene, scene === "home" ? bareDial : undefined);
  }, [canvas, scene]);
  return (
    <StageCanvas.Provider value={canvas}>
      <div ref={ref} className="aomi-guided-stage" data-scene={scene}>
        {children}
      </div>
    </StageCanvas.Provider>
  );
}
