"use client";

/**
 * Official wallet brand marks — synced from aomi-portal brands.tsx.
 * SVG paths mirror shadcn-registry wallet icons, rendered in each brand's color.
 */

import { PrivyWalletIcon } from "@/icons/wallet-icons";
import { markup, type BrandProps } from "./brand-mark";

export const MetaMaskMark = markup(
  "0 0 142 136.878",
  '<path d="M132.682 132.192l-30.583-9.106-23.063 13.787-16.092-.007-23.077-13.78-30.569 9.106L0 100.801l9.299-34.839L0 36.507 9.299 0l47.766 28.538h27.85L132.682 0l9.299 36.507-9.299 29.455 9.299 34.839-9.299 31.391z" fill="currentColor" opacity=".2"/><path d="M9.305 0l47.767 28.558-1.899 19.599L9.305 0zm30.57 100.814 21.017 16.01-21.017 6.261v-22.271zm19.337-26.469-4.039-26.174L29.317 65.97l-.014-.007v.013l.08 18.321 10.485-9.951h19.344zm73.47-74.345L84.915 28.558l1.893 19.599L132.682 0zm-30.569 100.814-21.018 16.01 21.018 6.261v-22.271zm10.565-34.839h.007-.007v-.013l-.006.007-25.857-17.798-4.039 26.174h19.336l10.492 9.95.074-18.32z" fill="currentColor" opacity=".56"/><path d="M39.868 123.085 9.299 132.191 0 100.814h39.868v22.271zm19.337-48.747 5.839 37.84-8.093-21.04-27.581-6.843 10.491-9.956h19.344zm42.907 48.747 30.57 9.106 9.299-31.378h-39.869v22.272zm-19.336-48.747-5.839 37.84 8.092-21.04 27.583-6.843-10.498-9.956H82.776z" fill="currentColor" opacity=".42"/><path d="M0 100.801l9.299-34.839h19.997l.073 18.327 27.584 6.843 8.092 21.039-4.16 4.633-21.017-16.01H0zm141.981 0-9.299-34.839h-19.998l-.073 18.327-27.582 6.843-8.093 21.039 4.159 4.633 21.018-16.01h39.868zM84.915 28.538h-27.85l-1.891 19.599 9.872 64.013h11.891l9.878-64.013z" fill="currentColor" opacity=".3"/><path d="M9.299 0 0 36.507l9.299 29.455h19.997l25.87-17.804L9.299 0zm44.127 81.938h-9.059l-4.932 4.835 17.524 4.344-3.533-9.186v.007zM132.682 0l9.299 36.507-9.299 29.455h-19.998L86.815 48.158 132.682 0zM88.568 81.938h9.072l4.932 4.841-17.544 4.353 3.54-9.201v.007zm-9.539 42.447 2.067-7.567-4.16-4.633h-11.9l-4.159 4.633 2.066 7.567" fill="currentColor" opacity=".9"/><path d="M79.029 124.384v12.495H62.945v-12.495h16.084z" fill="currentColor" opacity=".5"/><path d="M39.875 123.072l23.083 13.8v-12.495l-2.067-7.566-21.016 6.261zm62.238 0-23.084 13.8v-12.495l2.067-7.566 21.017 6.261z" fill="currentColor" opacity=".72"/>',
  "#F6851B",
);

export const RabbyMark = markup(
  "0 0 161 160",
  '<path d="M148.047 88.617c5.401-12.11-21.298-45.944-46.804-60.04-16.077-10.919-32.83-9.419-36.223-4.625-7.446 10.523 24.657 19.439 46.126 29.843-4.615 2.012-8.964 5.623-11.522 10.24-8.004-8.771-25.571-16.324-46.185-10.24-13.891 4.1-25.435 13.766-29.897 28.366a8.69 8.69 0 0 0-3.548-.753c-4.829 0-8.744 3.93-8.744 8.777s3.915 8.778 8.744 8.778c.895 0 3.694-.603 3.694-.603l44.725.325c-17.886 28.483-32.022 32.646-32.022 37.581s13.525 3.597 18.604 1.758c24.311-8.805 50.422-36.247 54.902-44.146 18.816 2.356 34.629 2.635 38.15-5.261z" fill="currentColor"/><path d="M64.484 29.359c1.511-3.021 11.72-3.358 25.584 3.197 10.176 4.811 21.013 15.552 21.641 18.215.273 1.158.433 2.634-.562 3.027l-.004-.002.003-.001c-17.702-8.579-42.632-16.146-46.662-24.436z" fill="currentColor" opacity=".45"/><path d="M58.669 71.877c14.846 0 21.235 4.823 26.325 13.882 3.626 6.455 2.821 16.666-1.019 23.563 3.6.895 6.767 1.883 9.57 2.959-4.547 4.25-9.751 8.663-15.286 12.71-7.536-1.93-14.384-3.763-24.767-6.434 4.438-4.861 9.509-11.252 14.922-19.872l-40.145-.292a48.64 48.64 0 0 1-.14-5.333c.391-18.421 22.375-21.183 30.54-21.183z" fill="currentColor" opacity=".3"/><path d="M23.006 96.5c1.64 13.994 9.563 19.478 25.753 21.101 16.19 1.623 25.477.535 37.841 1.664 10.327.943 19.547 6.225 22.967 4.399 3.079-1.642 1.356-7.577-2.763-11.385-5.339-4.936-12.729-8.368-25.731-9.585 2.591-7.122 1.865-17.108-2.16-22.541-5.819-7.855-16.56-11.406-30.154-9.855C34.557 71.919 20.948 78.938 23.006 96.5z" fill="currentColor" opacity=".62"/>',
  "#8697FF",
);

export const WalletConnectMark = markup(
  "0 0 480 332",
  '<path d="m126.613 93.9842c62.622-61.3123 164.152-61.3123 226.775 0l7.536 7.3788c3.131 3.066 3.131 8.036 0 11.102l-25.781 25.242c-1.566 1.533-4.104 1.533-5.67 0l-10.371-10.154c-43.687-42.7734-114.517-42.7734-158.204 0l-11.107 10.874c-1.565 1.533-4.103 1.533-5.669 0l-25.781-25.242c-3.132-3.066-3.132-8.036 0-11.102zm280.093 52.2038 22.946 22.465c3.131 3.066 3.131 8.036 0 11.102l-103.463 101.301c-3.131 3.065-8.208 3.065-11.339 0l-73.432-71.896c-.783-.767-2.052-.767-2.835 0l-73.43 71.896c-3.131 3.065-8.208 3.065-11.339 0l-103.4657-101.302c-3.1311-3.066-3.1311-8.036 0-11.102l22.9456-22.466c3.1311-3.065 8.2077-3.065 11.3388 0l73.4333 71.897c.782.767 2.051.767 2.834 0l73.429-71.897c3.131-3.065 8.208-3.065 11.339 0l73.433 71.897c.783.767 2.052.767 2.835 0l73.431-71.895c3.132-3.066 8.208-3.066 11.339 0z" fill="currentColor"/>',
  "#3B99FC",
);

export const RainbowMark = markup(
  "0 0 80 80",
  '<path d="M0 18h6c30.928 0 56 25.072 56 56v6h12a6 6 0 0 0 6-6C80 33.131 46.869 0 6 0a6 6 0 0 0-6 6v12z" fill="currentColor"/><path d="M64 74h16a6 6 0 0 1-6 6H64v-6z" fill="currentColor" opacity=".82"/><path d="M6 0v16H0V6a6 6 0 0 1 6-6z" fill="currentColor" opacity=".82"/><path d="M0 16h6c32.033 0 58 25.968 58 58v6H46v-6c0-22.091-17.909-40-40-40H0V16z" fill="currentColor" opacity=".64"/><path d="M48 74h16v6H48v-6z" fill="currentColor" opacity=".52"/><path d="M0 32V16h6v16H0z" fill="currentColor" opacity=".52"/><path d="M0 42a6 6 0 0 0 6 6c14.359 0 26 11.641 26 26a6 6 0 0 0 6 6h10v-6C48 50.804 29.196 32 6 32H0v10z" fill="currentColor" opacity=".38"/><path d="M32 74h16v6H38a6 6 0 0 1-6-6z" fill="currentColor" opacity=".34"/><path d="M6 48a6 6 0 0 1-6-6V32h6v16z" fill="currentColor" opacity=".34"/>',
  "#174299",
);

// Connection marks: the apps and bots that use an account.

/** The Telegram mark (Simple Icons). */
export const TelegramMark = markup(
  "0 0 24 24",
  '<path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" fill="currentColor"/>',
  "#2AABEE",
);

/** Claude's mark (Simple Icons). */
export const ClaudeMark = markup(
  "0 0 24 24",
  '<path d="m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z" fill="currentColor"/>',
  "#D97757",
);

/** OpenAI's mark, in the text color (Simple Icons). */
export const OpenAIMark = markup(
  "0 0 24 24",
  '<path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z" fill="currentColor"/>',
  "currentColor",
);

/** Cursor's mark, in the text color (Simple Icons). */
export const CursorMark = markup(
  "0 0 24 24",
  '<path d="M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23" fill="currentColor"/>',
  "currentColor",
);

/** Grok's mark, in the text color: the two shapes of xAI's own icon
 * (https://grok.com/images/favicon.svg), without its tile. */
export const GrokMark = markup(
  "56 56 400 400",
  '<path d="M210.484 312.759L343.465 210.383C349.984 205.364 359.302 207.322 362.408 215.117C378.758 256.231 371.454 305.64 338.925 339.563C306.397 373.487 261.137 380.927 219.768 363.983L174.577 385.803C239.394 432.008 318.104 420.581 367.289 369.251C406.303 328.564 418.386 273.104 407.088 223.091L407.19 223.198C390.807 149.726 411.218 120.359 453.03 60.3072C454.02 58.8833 455.01 57.4595 456 56L400.978 113.382V113.204L210.45 312.794" fill="currentColor"/><path d="M183.042 337.641C136.519 291.294 144.54 219.567 184.236 178.203C213.59 147.59 261.683 135.096 303.666 153.464L348.755 131.75C340.632 125.627 330.221 119.042 318.275 114.414C264.277 91.2407 199.63 102.774 155.735 148.516C113.513 192.549 100.236 260.254 123.036 318.027C140.069 361.206 112.148 391.748 84.0229 422.575C74.0561 433.503 64.0553 444.431 56 456L183.007 337.677" fill="currentColor"/>',
  "currentColor",
);

/** Google's "G" in its standard colors, cut from the button artwork Google publishes
 * (https://developers.google.com/identity/branding-guidelines). Never recolor it. */
export const GoogleMark = markup(
  "10 10 20 20",
  '<mask id="aomi-google-mask" style="mask-type:alpha" maskUnits="userSpaceOnUse" x="10" y="10" width="20" height="20"><path d="M29.3987 18.1814H19.9849V22.0445H25.3598C25.1286 23.294 24.4294 24.3596 23.3676 25.0712C22.4746 25.6716 21.3266 26.0211 19.9849 26.0211C17.3864 26.0211 15.1823 24.2666 14.3947 21.9004C14.1952 21.2989 14.0853 20.6599 14.0853 19.9983C14.0853 19.3367 14.1952 18.6966 14.3947 18.0962C15.1823 15.7311 17.3864 13.9755 19.9849 13.9755C21.4524 13.9755 22.767 14.4816 23.8039 15.4713L26.6653 12.6057C24.936 10.9908 22.6786 10 19.9849 10C16.0832 10 12.705 12.2414 11.0618 15.5076C10.383 16.8592 10 18.3834 10 19.9994C10 21.6155 10.383 23.1396 11.0618 24.4913C12.705 27.7597 16.0832 30 19.9849 30C22.6797 30 24.9485 29.1137 26.6018 27.5861C28.4887 25.8452 29.5732 23.2702 29.5732 20.2275C29.5732 19.5182 29.5131 18.835 29.3987 18.1825V18.1814Z" fill="#E94FFF"/></mask><g mask="url(#aomi-google-mask)"><g filter="url(#aomi-google-filter0_f)"><g clip-path="url(#aomi-google-paint0_angular_clip_path)"><g transform="matrix(0.00804129 -0.00805186 0.00804128 0.00805186 19.6819 19.7927)"><foreignObject x="-2105.64" y="-2105.64" width="4211.29" height="4211.29"><div xmlns="http://www.w3.org/1999/xhtml" style="background:conic-gradient(from 90deg,rgba(255, 70, 65, 1) 0deg,rgba(255, 70, 65, 1) 4.14555deg,rgba(49, 134, 255, 1) 39.154deg,rgba(49, 134, 255, 1) 72.0044deg,rgba(0, 165, 183, 1) 96.7463deg,rgba(14, 188, 95, 1) 120.897deg,rgba(14, 188, 95, 1) 154.722deg,rgba(108, 196, 0, 1) 179.136deg,rgba(255, 204, 0, 1) 203.588deg,rgba(255, 211, 20, 1) 226.915deg,rgba(255, 204, 0, 1) 251.688deg,rgba(255, 106, 43, 1) 273.129deg,rgba(253, 70, 65, 1) 289.305deg,rgba(255, 70, 65, 1) 359.593deg,rgba(255, 70, 65, 1) 360deg);height:100%;width:100%;opacity:1"></div></foreignObject></g></g><path d="M7.25922 19.7927C7.25922 12.6759 13.0209 6.90668 20.1283 6.90668C27.2357 6.90668 32.9973 12.6759 32.9973 19.7927C32.9973 26.9094 27.2357 32.6786 20.1283 32.6786C13.0209 32.6786 7.25921 26.9094 7.25922 19.7927Z"/></g><g filter="url(#aomi-google-filter1_f)"><ellipse cx="20.0496" cy="20.2413" rx="5.39634" ry="2.83537" transform="rotate(24.4473 20.0496 20.2413)" fill="#3186FF"/></g><g filter="url(#aomi-google-filter2_f)"><ellipse cx="33.3538" cy="18.2155" rx="7.43918" ry="3.09357" fill="#3186FF"/></g><g filter="url(#aomi-google-filter3_f)"><ellipse cx="25.2744" cy="16.2195" rx="7.40854" ry="2.37805" fill="#FF4641"/></g><g filter="url(#aomi-google-filter4_f)"><ellipse cx="29.5427" cy="12.9268" rx="7.40854" ry="2.37805" fill="#FF5B8B"/></g><g filter="url(#aomi-google-filter5_f)"><ellipse cx="24.4817" cy="19.878" rx="8.5061" ry="3.10976" fill="#3186FF"/></g><g filter="url(#aomi-google-filter6_f)"><ellipse cx="25.1842" cy="14.0197" rx="4.53882" ry="2.37805" transform="rotate(-28.6599 25.1842 14.0197)" fill="#FF4641"/></g></g><defs><filter id="aomi-google-filter0_f" x="5.25922" y="4.90668" width="29.7381" height="29.772" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feFlood flood-opacity="0" result="BackgroundImageFix"/><feBlend mode="normal" in="SourceGraphic" in2="BackgroundImageFix" result="shape"/><feGaussianBlur stdDeviation="1" result="effect1_foregroundBlur"/></filter><clipPath id="aomi-google-paint0_angular_clip_path"><path d="M7.25922 19.7927C7.25922 12.6759 13.0209 6.90668 20.1283 6.90668C27.2357 6.90668 32.9973 12.6759 32.9973 19.7927C32.9973 26.9094 27.2357 32.6786 20.1283 32.6786C13.0209 32.6786 7.25921 26.9094 7.25922 19.7927Z"/></clipPath><filter id="aomi-google-filter1_f" x="12.9977" y="14.828" width="14.1038" height="10.8265" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feFlood flood-opacity="0" result="BackgroundImageFix"/><feBlend mode="normal" in="SourceGraphic" in2="BackgroundImageFix" result="shape"/><feGaussianBlur stdDeviation="1" result="effect1_foregroundBlur"/></filter><filter id="aomi-google-filter2_f" x="23.9146" y="13.1219" width="18.8784" height="10.1871" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feFlood flood-opacity="0" result="BackgroundImageFix"/><feBlend mode="normal" in="SourceGraphic" in2="BackgroundImageFix" result="shape"/><feGaussianBlur stdDeviation="1" result="effect1_foregroundBlur"/></filter><filter id="aomi-google-filter3_f" x="15.8659" y="11.8415" width="18.8171" height="8.7561" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feFlood flood-opacity="0" result="BackgroundImageFix"/><feBlend mode="normal" in="SourceGraphic" in2="BackgroundImageFix" result="shape"/><feGaussianBlur stdDeviation="1" result="effect1_foregroundBlur"/></filter><filter id="aomi-google-filter4_f" x="20.1341" y="8.54878" width="18.8171" height="8.7561" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feFlood flood-opacity="0" result="BackgroundImageFix"/><feBlend mode="normal" in="SourceGraphic" in2="BackgroundImageFix" result="shape"/><feGaussianBlur stdDeviation="1" result="effect1_foregroundBlur"/></filter><filter id="aomi-google-filter5_f" x="13.9756" y="14.7683" width="21.0122" height="10.2195" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feFlood flood-opacity="0" result="BackgroundImageFix"/><feBlend mode="normal" in="SourceGraphic" in2="BackgroundImageFix" result="shape"/><feGaussianBlur stdDeviation="1" result="effect1_foregroundBlur"/></filter><filter id="aomi-google-filter6_f" x="19.0404" y="9.00419" width="12.2878" height="10.0309" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feFlood flood-opacity="0" result="BackgroundImageFix"/><feBlend mode="normal" in="SourceGraphic" in2="BackgroundImageFix" result="shape"/><feGaussianBlur stdDeviation="1" result="effect1_foregroundBlur"/></filter></defs>',
  "currentColor",
);

/** The Model Context Protocol mark (Simple Icons, CC0), for any MCP client. */
export const McpMark = markup(
  "0 0 24 24",
  '<path d="M13.85 0a4.16 4.16 0 0 0-2.95 1.217L1.456 10.66a.835.835 0 0 0 0 1.18.835.835 0 0 0 1.18 0l9.442-9.442a2.49 2.49 0 0 1 3.541 0 2.49 2.49 0 0 1 0 3.541L8.59 12.97l-.1.1a.835.835 0 0 0 0 1.18.835.835 0 0 0 1.18 0l.1-.098 7.03-7.034a2.49 2.49 0 0 1 3.542 0l.049.05a2.49 2.49 0 0 1 0 3.54l-8.54 8.54a1.96 1.96 0 0 0 0 2.755l1.753 1.753a.835.835 0 0 0 1.18 0 .835.835 0 0 0 0-1.18l-1.753-1.753a.266.266 0 0 1 0-.394l8.54-8.54a4.185 4.185 0 0 0 0-5.9l-.05-.05a4.16 4.16 0 0 0-2.95-1.218c-.2 0-.401.02-.6.048a4.17 4.17 0 0 0-1.17-3.552A4.16 4.16 0 0 0 13.85 0m0 3.333a.84.84 0 0 0-.59.245L6.275 10.56a4.186 4.186 0 0 0 0 5.902 4.186 4.186 0 0 0 5.902 0L19.16 9.48a.835.835 0 0 0 0-1.18.835.835 0 0 0-1.18 0l-6.985 6.984a2.49 2.49 0 0 1-3.54 0 2.49 2.49 0 0 1 0-3.54l6.983-6.985a.835.835 0 0 0 0-1.18.84.84 0 0 0-.59-.245" fill="currentColor"/>',
  "currentColor",
);

export function PrivyMark({
  size = 14,
  style,
  className,
  ...props
}: BrandProps) {
  return (
    <PrivyWalletIcon
      width={size}
      height={size}
      className={["shrink-0", className].filter(Boolean).join(" ")}
      style={{ color: "#FF775F", ...style }}
      {...props}
    />
  );
}

// Badge marks are one shape in the mark's color with the glyph cut out
// (even-odd), so they follow the text color like the other marks.
export const PhantomMark = markup(
  "0 0 128 128",
  '<path fill-rule="evenodd" d="M64 0a64 64 0 1 0 0 128A64 64 0 1 0 64 0ZM55.6416 82.1477C50.8744 89.4525 42.8862 98.6966 32.2568 98.6966C27.232 98.6966 22.4004 96.628 22.4004 87.6424C22.4004 64.7584 53.6445 29.3335 82.6339 29.3335C99.1257 29.3335 105.697 40.7755 105.697 53.7689C105.697 70.4471 94.8739 89.5171 84.1156 89.5171C80.7013 89.5171 79.0264 87.6424 79.0264 84.6688C79.0264 83.8931 79.1552 83.0527 79.4129 82.1477C75.7409 88.4182 68.6546 94.2361 62.0192 94.2361C57.1877 94.2361 54.7397 91.1979 54.7397 86.9314C54.7397 85.3799 55.0618 83.7638 55.6416 82.1477ZM80.6133 53.3182C80.6133 57.1044 78.3795 58.9975 75.8806 58.9975C73.3438 58.9975 71.1479 57.1044 71.1479 53.3182C71.1479 49.532 73.3438 47.6389 75.8806 47.6389C78.3795 47.6389 80.6133 49.532 80.6133 53.3182ZM94.8102 53.3184C94.8102 57.1046 92.5763 58.9977 90.0775 58.9977C87.5407 58.9977 85.3447 57.1046 85.3447 53.3184C85.3447 49.5323 87.5407 47.6392 90.0775 47.6392C92.5763 47.6392 94.8102 49.5323 94.8102 53.3184Z" fill="currentColor"/>',
  "#AB9FF2",
);

export const CoinbaseMark = markup(
  "0 0 24 24",
  '<path fill-rule="evenodd" d="M12 0a12 12 0 1 0 0 24 12 12 0 1 0 0-24ZM9.5 7.5h5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2Z" fill="currentColor"/>',
  "#0052FF",
);

export const BackpackMark = markup(
  "0 0 32 32",
  '<path fill-rule="evenodd" d="M8 0h16a8 8 0 0 1 8 8v16a8 8 0 0 1-8 8H8a8 8 0 0 1-8-8V8a8 8 0 0 1 8-8ZM11 10.5h10c1.1 0 2 .9 2 2v10.2c0 1.1-.9 2-2 2H11c-1.1 0-2-.9-2-2V12.5c0-1.1.9-2 2-2ZM12.2 10.5V9.2c0-1.93 1.57-3.5 3.5-3.5h.6c1.93 0 3.5 1.57 3.5 3.5v1.3h-1.6V9.2c0-1.05-.85-1.9-1.9-1.9h-.6c-1.05 0-1.9.85-1.9 1.9v1.3ZM14.2 14.2h3.6a1 1 0 0 1 1 1v1.2a1 1 0 0 1-1 1h-3.6a1 1 0 0 1-1-1v-1.2a1 1 0 0 1 1-1ZM10.7 18.1h10.6a.7.7 0 0 1 0 1.4H10.7a.7.7 0 0 1 0-1.4Z" fill="currentColor"/>',
  "#E33E3F",
);

const WALLET_MARKS: Record<string, (p: BrandProps) => React.ReactNode> = {
  metamask: MetaMaskMark,
  rabby: RabbyMark,
  coinbase: CoinbaseMark,
  walletconnect: WalletConnectMark,
  rainbow: RainbowMark,
  phantom: PhantomMark,
  backpack: BackpackMark,
  privy: PrivyMark,
};

/** Resolve persisted labels such as "Rabby 1" to their canonical brand. */
export function resolveWalletBrandKey(value: string): string | null {
  const key = value.toLowerCase().replace(/[^a-z0-9]+/g, "");
  if (key.includes("metamask")) return "metamask";
  if (key.includes("rabby")) return "rabby";
  if (key.includes("coinbase")) return "coinbase";
  if (key.includes("walletconnect")) return "walletconnect";
  if (key.includes("rainbow")) return "rainbow";
  if (key.includes("phantom")) return "phantom";
  if (key.includes("backpack")) return "backpack";
  if (key.includes("privy")) return "privy";
  return null;
}

/** Wallet id or name → brand mark (null when unknown). */
export function WalletMark({
  name,
  size = 16,
  className,
  style,
}: {
  name: string;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  const key = resolveWalletBrandKey(name);
  const Mark = key ? WALLET_MARKS[key] : undefined;
  return Mark ? <>{Mark({ size, className, style })}</> : null;
}
