export function pageHead(title: string, description: string) {
  return { meta: [
    { title: `${title} — Storeverse` },
    { name: 'description', content: description },
    { property: 'og:title', content: `${title} — Storeverse` },
    { property: 'og:description', content: description },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] };
}