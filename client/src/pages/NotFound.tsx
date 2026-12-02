import usePageTitle from "../hooks/usePageTitle"

export default function NotFound() {
    usePageTitle("Page not found")
    return (
        <h1>404 Error. Not found</h1>
    )
}