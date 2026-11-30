import { KREXA_WEBP } from "@/icons/skills/skill-icons";

/**
 * Preview only. The same files as `icon.svg` of erc20, spl-token, bridge, swap
 * and solana-rwa (branch design/unified-ui), shown before a release of those
 * packages ships them. Krexa is main's published raster; a package needs a
 * vector of it. Remove once their `icon_url` is set.
 */
const ICONS: Record<string, string> = {
  "aomi/erc20":
    "data:image/svg+xml,%3Csvg viewBox=%220 0 24 24%22 fill=%22currentColor%22 xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cpath fill-rule=%22evenodd%22 d=%22M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21Zm0 1.6a8.9 8.9 0 1 1 0 17.8 8.9 8.9 0 0 1 0-17.8Z%22/%3E%3Cpath d=%22M12 6.42L8.512 12.103L12 14.127L15.488 12.103Z%22/%3E%3Cpath opacity=%22.62%22 d=%22M12 14.776L8.512 12.754L12 17.58L15.488 12.754Z%22/%3E%3C/svg%3E",
  "aomi/spl-token":
    "data:image/svg+xml,%3Csvg viewBox=%220 0 24 24%22 fill=%22currentColor%22 xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cpath fill-rule=%22evenodd%22 d=%22M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21Zm0 1.6a8.9 8.9 0 1 1 0 17.8 8.9 8.9 0 0 1 0-17.8Z%22/%3E%3Cg transform=%22translate(7.2000 8.2380) scale(0.024139)%22%3E%3Cpath d=%22M64.6 237.9c2.4-2.4 5.7-3.8 9.2-3.8h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1l62.7-62.7z%22/%3E%3Cpath opacity=%22.7%22 d=%22M64.6 3.8C67.1 1.4 70.4 0 73.8 0h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1L64.6 3.8z%22/%3E%3Cpath opacity=%22.85%22 d=%22M333.1 120.1c-2.4-2.4-5.7-3.8-9.2-3.8H6.5c-5.8 0-8.7 7-4.6 11.1l62.7 62.7c2.4 2.4 5.7 3.8 9.2 3.8h317.4c5.8 0 8.7-7 4.6-11.1l-62.7-62.7z%22/%3E%3C/g%3E%3C/svg%3E",
  "aomi/bridge":
    "data:image/svg+xml,%3Csvg viewBox=%220 0 256 256%22 fill=%22currentColor%22 xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cpath fill-rule=%22evenodd%22 d=%22M128 14a114 114 0 1 0 0 228a114 114 0 0 0 0-228Zm0 17a97 97 0 1 1 0 194a97 97 0 0 1 0-194Z%22/%3E%3Cpath transform=%22translate(53.76 53.76) scale(.58)%22 stroke=%22currentColor%22 stroke-width=%227%22 d=%22M232,160H200V101.34a71.89,71.89,0,0,0,29,21.42,8,8,0,0,0,6-14.83A55.78,55.78,0,0,1,200,56a8,8,0,0,0-16,0A56,56,0,0,1,72,56a8,8,0,0,0-16,0,55.78,55.78,0,0,1-35,51.93,8,8,0,0,0,6,14.83,71.89,71.89,0,0,0,29-21.42V160H24a8,8,0,0,0,0,16H56v24a8,8,0,0,0,16,0V176H184v24a8,8,0,0,0,16,0V176h32a8,8,0,0,0,0-16Zm-88-33.8V160H112V126.2a72,72,0,0,0,32,0Zm-72-25a72.47,72.47,0,0,0,24,19.27V160H72ZM160,160V120.48a72.47,72.47,0,0,0,24-19.27V160Z%22/%3E%3C/svg%3E",
  "aomi/swap":
    "data:image/svg+xml,%3Csvg viewBox=%220 0 256 256%22 fill=%22currentColor%22 xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cpath fill-rule=%22evenodd%22 d=%22M128 14a114 114 0 1 0 0 228a114 114 0 0 0 0-228Zm0 17a97 97 0 1 1 0 194a97 97 0 0 1 0-194Z%22/%3E%3Cpath transform=%22translate(53.76 53.76) scale(.58)%22 stroke=%22currentColor%22 stroke-width=%227%22 d=%22M213.66,181.66l-32,32a8,8,0,0,1-11.32-11.32L188.69,184H48a8,8,0,0,1,0-16H188.69l-18.35-18.34a8,8,0,0,1,11.32-11.32l32,32A8,8,0,0,1,213.66,181.66Zm-139.32-64a8,8,0,0,0,11.32-11.32L67.31,88H208a8,8,0,0,0,0-16H67.31L85.66,53.66A8,8,0,0,0,74.34,42.34l-32,32a8,8,0,0,0,0,11.32Z%22/%3E%3C/svg%3E",
  "aomi/solana-rwa":
    "data:image/svg+xml,%3Csvg viewBox=%220 0 256 256%22 fill=%22currentColor%22 xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cpath fill-rule=%22evenodd%22 d=%22M128 14a114 114 0 1 0 0 228a114 114 0 0 0 0-228Zm0 17a97 97 0 1 1 0 194a97 97 0 0 1 0-194Z%22/%3E%3Cpath transform=%22translate(53.76 53.76) scale(.58)%22 stroke=%22currentColor%22 stroke-width=%227%22 d=%22M240,208H224V96a16,16,0,0,0-16-16H144V32a16,16,0,0,0-24.88-13.32L39.12,72A16,16,0,0,0,32,85.34V208H16a8,8,0,0,0,0,16H240a8,8,0,0,0,0-16ZM208,96V208H144V96ZM48,85.34,128,32V208H48ZM112,112v16a8,8,0,0,1-16,0V112a8,8,0,1,1,16,0Zm-32,0v16a8,8,0,0,1-16,0V112a8,8,0,1,1,16,0Zm0,56v16a8,8,0,0,1-16,0V168a8,8,0,0,1,16,0Zm32,0v16a8,8,0,0,1-16,0V168a8,8,0,0,1,16,0Z%22/%3E%3C/svg%3E",
  "aomi/krexa": `data:image/svg+xml,%3Csvg viewBox=%2221 19 86 86%22 xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cimage href=%22${KREXA_WEBP}%22 width=%22120%22 height=%22120%22/%3E%3C/svg%3E`,
};

export const packageIconUrl = (row: {
  id: string;
  icon_url?: string | null;
}): string | null => row.icon_url ?? ICONS[row.id] ?? null;
