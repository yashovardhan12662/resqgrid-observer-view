/** Head tags for a signed-in page. These pages are private, so they are not indexed. */
export function pageHead(title: string, description: string) {
  return {
    meta: [
      { title: `${title} — RESQGRID AI` },
      { name: "description", content: description },
      { property: "og:title", content: `${title} — RESQGRID AI` },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  };
}
