import { useEffect } from "react"

const SITE_NAME = "LittlePointers"

// Names the browser tab for the page on screen, e.g. "Join a Room – LittlePointers".
// Screen readers read it out, and it's what shows in tabs, history and bookmarks,
// so every page needs its own (WCAG 2.4.2). Leave the title out for just the site name.
export default function usePageTitle(title?: string) {
    useEffect(() => {
        document.title = title ? `${title} – ${SITE_NAME}` : SITE_NAME
    }, [title])
}
