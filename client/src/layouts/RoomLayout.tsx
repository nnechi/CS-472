import { Outlet } from "react-router-dom"
import SkipLink from "../components/SkipLink"

// Plain page frame for focused tasks like creating a room. No dashboard menu.
// Pages draw their own header and <main>, so this only sets the background
// and adds the skip link.
export default function RoomLayout() {
    return(
        <div className="min-h-screen bg-white text-brand">
            <SkipLink />
            <Outlet />
        </div>
    )
}
