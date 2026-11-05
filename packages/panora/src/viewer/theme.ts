/**
 * Themes: the colours and fonts the renderer uses. The renderer never contains a colour
 * itself; it always asks the theme.
 */
import type { Tone } from "../core/types";

export interface Theme {
  /** Colour behind the whole map. */
  background: string;
  cardFill: string;
  cardBorder: string;
  /** Border of the card under the pointer. */
  cardBorderHover: string;
  /** Border of the selected card. */
  accent: string;
  text: string;
  textMuted: string;
  /** Colour of an ordinary arrow. */
  link: string;
  /** A CSS font-family list. */
  font: string;
  /** Colour of a kind mark, per tone. */
  tones: Record<Tone, string>;
  /** Pale fill of an area, per tone. */
  tints: Record<Tone, string>;
}

const TONES: Record<Tone, string> = {
  teal: "#1D9E75",
  amber: "#EF9F27",
  purple: "#7F77DD",
  blue: "#378ADD",
  coral: "#D85A30",
  gray: "#888780",
};

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export const LIGHT_THEME: Theme = Object.freeze({
  background: "#F6F4EF",
  cardFill: "#FFFFFF",
  cardBorder: "#D8D4CA",
  cardBorderHover: "#A8A59B",
  accent: "#2F6FD0",
  text: "#2C2C2A",
  textMuted: "#5F5E5A",
  link: "#77736A",
  font: FONT,
  tones: TONES,
  tints: {
    teal: "#E1F5EE",
    amber: "#FAEEDA",
    purple: "#EEEDFE",
    blue: "#E6F1FB",
    coral: "#FAECE7",
    gray: "#EFEDE6",
  },
});

export const DARK_THEME: Theme = Object.freeze({
  background: "#1F1E1C",
  cardFill: "#2B2A27",
  cardBorder: "#45433E",
  cardBorderHover: "#7A776E",
  accent: "#6FA8F5",
  text: "#ECEAE3",
  textMuted: "#A8A69D",
  link: "#9A978E",
  font: FONT,
  tones: TONES,
  tints: {
    teal: "#0B2B24",
    amber: "#33240C",
    purple: "#24223F",
    blue: "#10263B",
    coral: "#38190F",
    gray: "#262523",
  },
});
