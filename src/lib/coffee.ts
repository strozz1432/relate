/** The "Buy us a coffee" link, shown once COFFEE_URL is set to an https address. */
export function coffeeUrl(): string | null {
  const url = process.env.COFFEE_URL?.trim();
  return url && /^https:\/\/[^\s"'<>]+$/.test(url) ? url : null;
}
