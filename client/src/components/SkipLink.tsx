import type { MouseEvent } from "react"

// The id of each page's <main>, where the skip link below jumps to.
export const MAIN_CONTENT_ID = "main-content"

// "Skip to main content": the first thing a keyboard user reaches on the page.
// It stays off screen until it has focus, then jumps past the header and menus
// to the page's <main id={MAIN_CONTENT_ID}> (WCAG 2.4.1).
export default function SkipLink() {
    function skip(event: MouseEvent<HTMLAnchorElement>) {
        const main = document.getElementById(MAIN_CONTENT_ID)
        if (!main) return
        // Focus <main> directly instead of following "#main-content", so the
        // router doesn't see a new address. It can only take focus for this jump.
        event.preventDefault()
        main.setAttribute("tabindex", "-1")
        main.addEventListener("blur", () => main.removeAttribute("tabindex"), { once: true })
        main.focus()
    }

    return (
        <a
            href={`#${MAIN_CONTENT_ID}`}
            onClick={skip}
            className="fixed left-4 top-4 z-[100] -translate-y-[200%] rounded-lg bg-white px-4 py-2 font-semibold text-brand shadow-lg focus:translate-y-0 focus:outline-none focus:ring-2 focus:ring-brand focus:ring-offset-2 motion-safe:transition-transform"
        >
            Skip to main content
        </a>
    )
}
