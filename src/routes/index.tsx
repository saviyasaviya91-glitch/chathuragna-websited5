import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";

// The real site is the static HTML at /home.html (served from /public).
// This TanStack route exists only to redirect "/" there.
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Chathuranga Classes" },
      { name: "description", content: "Chathuranga Classes — ICT lessons, papers, zoom classes and the Chathuranga AI tutor." },
      { "http-equiv": "refresh", content: "0; url=/home.html" } as never,
    ],
  }),
  component: Redirect,
});

function Redirect() {
  useEffect(() => {
    window.location.replace("/home.html");
  }, []);
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#0b0f14", color: "#d4af37", fontFamily: "system-ui" }}>
      <a href="/home.html" style={{ color: "#d4af37" }}>Loading Chathuranga Classes…</a>
    </div>
  );
}
