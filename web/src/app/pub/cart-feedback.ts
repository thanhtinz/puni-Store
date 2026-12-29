// Puni adaptation of Lucian UX/UI Prompt #442, MIT © 2026 Seokwoooo.
// See preview/LICENSE-Lucian.txt. Presentation only, after a successful local add.
export function cartFeedback(source: HTMLButtonElement) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !source.animate) return;
  const shop = source.closest(".pub10");
  if (!shop) return;
  const cart = Array.from(shop.querySelectorAll<HTMLButtonElement>(".kk-cartbtn, .kk-mcart"))
    .find((button) => button.getClientRects().length > 0);
  if (!cart) return;
  const origin = source.getBoundingClientRect();
  const target = cart.getBoundingClientRect();
  if (target.bottom <= 0 || target.top >= innerHeight) return;
  const x = origin.left + origin.width / 2;
  const y = origin.top + origin.height / 2;
  const dx = target.left + target.width / 2 - x;
  const dy = target.top + target.height / 2 - y;

  // Use the displayed cover without another image request. Some decor and
  // Boost views render SVG or video instead, so the default is a small token.
  const cover = source.closest(".kk-detail")?.querySelector<HTMLImageElement>(".kk-dcover img.dtimg");
  const dot = document.createElement("canvas");
  dot.width = dot.height = 64;
  dot.setAttribute("aria-hidden", "true");
  Object.assign(dot.style, {
    position: "fixed", left: `${x - 14}px`, top: `${y - 14}px`, zIndex: "125",
    width: "28px", height: "28px", borderRadius: "9px", pointerEvents: "none",
    backgroundColor: "var(--puni-action, #6237df)", boxShadow: "0 0 0 2px white",
  });
  if (cover?.complete && cover.naturalWidth && cover.naturalHeight) {
    const scale = 64 / Math.max(cover.naturalWidth, cover.naturalHeight);
    const w = cover.naturalWidth * scale, h = cover.naturalHeight * scale;
    dot.getContext("2d")?.drawImage(cover, (64 - w) / 2, (64 - h) / 2, w, h);
  }
  document.body.append(dot);
  const fly = dot.animate([
    { transform: "scale(.55)", opacity: .8 },
    { transform: `translate(${dx * .35 - 26}px, ${Math.min(-28, dy * .65)}px) rotate(-16deg)`, opacity: 1, offset: .45 },
    { transform: `translate(${dx}px, ${dy}px) scale(.3)`, opacity: .2 },
  ], { duration: 370, easing: "cubic-bezier(.28,.68,.45,1)" });
  fly.oncancel = () => dot.remove();
  fly.onfinish = () => {
    dot.remove();
    if (!cart.isConnected || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    cart.querySelector("svg")?.animate(
      [{ transform: "none" }, { transform: "rotate(-13deg)" }, { transform: "rotate(7deg)" }, { transform: "none" }],
      { duration: 285, easing: "ease-out" },
    );
    cart.querySelector(".cbadge")?.animate(
      [{ transform: "none" }, { transform: "translateY(-2px) scale(1.24)" }, { transform: "none" }],
      { duration: 275, easing: "ease-out" },
    );
  };
}
