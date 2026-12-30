import type { Layer } from "../canvas";
import { css, WHITE } from "../paint";
import { paintGlass, type Glass } from "./glass";
import { measured, middle, noPearl, say, unitIn, type Draw } from "./measure";
import { readingAt } from "../series";

/** Half the beam's height, where the glass starts and how steeply it opens. */
const HALF = 0.18;
const EDGE = -0.34;
const SLOPE = 0.44;

const glass: Glass = {
  edges: [-1.14, -0.98, 1.14, 0.98],
  source: `
vec4 picture(vec2 p){
  const float B=${HALF},L=.86,slope=${SLOPE};
  float split=B-2.*B*value,x=p.x-(${EDGE}),g=max(x,0.)*slope,soft=.004+max(x,0.)*.022;
  float up=smoothstep(soft,-soft,p.y-g-B)*smoothstep(-soft,soft,p.y-g-split);
  float down=smoothstep(-soft,soft,p.y+g+B)*smoothstep(soft,-soft,p.y+g-split);
  float before=step(x,0.),far=exp(-max(x,0.)*.28)*smoothstep(1.10,.50,p.x),edge=smoothstep(-1.12,-.62,p.x);
  float beam=smoothstep(soft,-soft,abs(p.y)-B);
  vec3 white=mix(LIGHT,vec3(1.),.4),coral=mix(ACCENT,WARM,.2);
  // The haze follows the light. On a side with no light it fades out.
  float fade=exp(-max(x,0.)*7.);
  float upper=exp(-max(max(p.y-g-B,split+g-p.y),0.)*7.)*step(split,p.y)*mix(fade,1.,smoothstep(0.,.04,value));
  float lower=exp(-max(max(-B-g-p.y,p.y+g-split),0.)*7.)*step(p.y,split)*mix(fade,1.,smoothstep(0.,.04,1.-value));
  float haze=exp(-max(abs(p.y)-B,0.)*7.)*before+(1.-before)*(upper+lower);
  vec4 c=vec4(mix(AIR,LIGHT,.2),haze*.26*edge*smoothstep(1.12,.2,p.x)*smoothstep(.98,.7,abs(p.y)));
  float a=beam*before*.96*edge;c=vec4(mix(c.rgb,white,a),max(c.a,a));
  a=up*(1.-before)*.96*far*step(1e-6,value);c=vec4(mix(c.rgb,white,a),max(c.a,a));
  a=down*(1.-before)*.96*far*step(1e-6,1.-value);c=vec4(mix(c.rgb,coral,a),max(c.a,a));
  vec2 q=vec2(x,p.y-split);
  float d=max(abs(q.y)-q.x*slope,q.x-L);
  if(d<.01){
    float u=q.x/L,w=q.y/max(q.x*slope,.001);
    vec3 s=mix(MID,AIR,.25+.25*u);
    float y=w*.55+.18*u-.12+.02*sin(time*.4)+.06*lean;
    s=mix(s,chrome(y*1.5,.02+.05*u),.50);
    float rim=min((q.x*slope-abs(q.y))*.915,L-q.x);
    s+=LIGHT*(exp(-rim*90.)*.55+exp(-rim*16.)*.16);
    s+=pearl(vec2(u*1.5-1.,w*.7),time*.2)*.14;
    a=over(d*.915)*.96;c=vec4(mix(c.rgb,s,a),max(c.a,a));
  }
  return c;
}`,
};

/** One beam meets the edge of the glass. Yes goes up and No goes down, and
 * each keeps the width it was given. */
const beamLayer = (yes: number): Layer => ({
  kind: "picture",
  rest: noPearl,
  draw(view, room, shown) {
    const unit = unitIn(room, view.rem, 2.02, 1.6);
    const { x, y } = middle(room);
    if (paintGlass(view, glass, { x, y, unit, value: yes, shown })) return;
    const { context } = view;
    const split = 2 * HALF * yes - HALF;
    const shape = (opacity: number, points: readonly [number, number][]) => {
      context.beginPath();
      for (const point of points) context.lineTo(...point);
      context.closePath();
      context.fillStyle = css(WHITE, opacity * shown);
      context.fill();
    };
    context.translate(x, y);
    context.scale(unit, unit);
    const rise = (1 - EDGE) * SLOPE;
    shape(0.9, [
      [-1, -HALF],
      [EDGE, -HALF],
      [EDGE, HALF],
      [-1, HALF],
    ]);
    if (yes > 0)
      shape(0.7, [
        [EDGE, -HALF],
        [1, -HALF - rise],
        [1, split - rise],
        [EDGE, split],
      ]);
    if (yes < 1)
      shape(0.35, [
        [EDGE, split],
        [1, split + rise],
        [1, HALF + rise],
        [EDGE, HALF],
      ]);
  },
});

export const beam: Draw = (visual) => {
  const market = measured(visual, ["yes", "no"]);
  if (!market) return;
  const [yes, no] = market.numbers as [number, number];
  if (yes < 0 || no < 0 || !(yes || no)) return;
  const estimate = readingAt(visual, "estimate");
  return {
    name: "beam",
    // The same as yes / (yes + no), without adding two very large numbers.
    layer: beamLayer(yes ? 1 / (1 + no / yes) : 0),
    label: [
      `A beam of light splits in two, up for Yes and down for No. ${say(market.readings[0]!)}. ${say(market.readings[1]!)}.`,
      estimate &&
        `A separate estimate, not a market price and not drawn: ${say(estimate)}.`,
    ]
      .filter(Boolean)
      .join(" "),
    reading: market.readings[0],
  };
};
