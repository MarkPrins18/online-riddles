import type { EveningRecap } from "./recap";

const WIDTH = 1080;
const HEIGHT = 1350;
const PAD = 90;

// Same palette as app/globals.css — canvas can't read CSS variables.
const COLORS = {
  bg: "#111111", card: "#1c1c1c", border: "#333333", accent: "#f6c326",
  paper: "#f3e9d2", grey: "#b9b2a2", danger: "#e5533f",
};

async function resolveFonts(): Promise<{ display: string; body: string }> {
  const fallback = { display: "Impact, sans-serif", body: "system-ui, sans-serif" };
  try {
    const styles = getComputedStyle(document.documentElement);
    const displayVar = styles.getPropertyValue("--font-anton").trim();
    const bodyVar = styles.getPropertyValue("--font-figtree").trim();
    const display = displayVar ? `${displayVar}, ${fallback.display}` : fallback.display;
    const body = bodyVar ? `${bodyVar}, ${fallback.body}` : fallback.body;
    await Promise.all([document.fonts.load(`400 64px ${display}`), document.fonts.load(`700 28px ${body}`)]).catch(() => undefined);
    return { display, body };
  } catch {
    return fallback;
  }
}

/** Every word on the card, already in the viewer's language. */
export type RecapImageText = {
  headline: string;
  subline: string;
  stamp: string;
  solved: string;
  unsolved: string;
  invite: string;
  host: string;
  brand: [string, string];
};

function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/**
 * The picture a group sends around afterwards. Spoiler-free on purpose (case
 * titles and outcomes, no solutions, questions or theories, no names), so it
 * can go to people who still have to play these cases. Carries the name and
 * address of the site: it's an invitation.
 */
export async function generateRecapImage(recap: EveningRecap, text: RecapImageText): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const { display, body } = await resolveFonts();

  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = COLORS.card;
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(44, 44, WIDTH - 88, HEIGHT - 88, 20);
  ctx.fill();
  ctx.stroke();

  // Wordmark
  ctx.textAlign = "left";
  ctx.font = `400 54px ${display}`;
  const [first, second] = text.brand;
  const brandX = PAD;
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(first, brandX, 160);
  ctx.fillStyle = COLORS.accent;
  ctx.fillText(second, brandX + ctx.measureText(first).width, 160);

  // Group result
  ctx.fillStyle = COLORS.paper;
  let size = 118;
  do {
    ctx.font = `400 ${size}px ${display}`;
    size -= 4;
  } while (ctx.measureText(text.headline).width > WIDTH - PAD * 2 && size > 50);
  ctx.fillText(text.headline, PAD, 330);
  ctx.fillStyle = COLORS.grey;
  ctx.font = `700 34px ${body}`;
  ctx.fillText(fit(ctx, text.subline, WIDTH - PAD * 2), PAD, 392);

  // One row per case
  let y = 500;
  for (const entry of recap.cases.slice(0, 7)) {
    const solved = entry.outcome === "solved";
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(PAD, y - 52);
    ctx.lineTo(WIDTH - PAD, y - 52);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `400 30px ${display}`;
    const label = solved ? text.solved : text.unsolved;
    const labelWidth = ctx.measureText(label).width + 28;
    ctx.fillStyle = solved ? COLORS.paper : COLORS.danger;
    ctx.fillRect(WIDTH - PAD - labelWidth, y - 32, labelWidth, 46);
    ctx.fillStyle = COLORS.bg;
    ctx.fillText(label, WIDTH - PAD - labelWidth + 14, y + 2);
    ctx.fillStyle = COLORS.paper;
    ctx.font = `700 34px ${body}`;
    ctx.fillText(fit(ctx, entry.puzzle_title, WIDTH - PAD * 2 - labelWidth - 30), PAD, y);
    y += 82;
  }

  // Stamp
  ctx.save();
  ctx.translate(WIDTH - 260, HEIGHT - 330);
  ctx.rotate(-0.16);
  ctx.font = `400 58px ${display}`;
  const stampWidth = ctx.measureText(text.stamp).width + 60;
  ctx.strokeStyle = COLORS.paper;
  ctx.lineWidth = 6;
  ctx.globalAlpha = 0.8;
  ctx.strokeRect(-stampWidth / 2, -50, stampWidth, 88);
  ctx.fillStyle = COLORS.paper;
  ctx.textAlign = "center";
  ctx.fillText(text.stamp, 0, 17);
  ctx.restore();

  // Invitation
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.accent;
  ctx.fillRect(PAD, HEIGHT - 230, WIDTH - PAD * 2, 118);
  ctx.fillStyle = COLORS.bg;
  ctx.font = `700 30px ${body}`;
  ctx.fillText(fit(ctx, text.invite, WIDTH - PAD * 2 - 60), PAD + 30, HEIGHT - 180);
  ctx.font = `400 42px ${display}`;
  ctx.fillText(text.host, PAD + 30, HEIGHT - 132);

  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
}
