/**
 * Whether a browser says it is a phone. Admin is made for a computer's screen and keyboard, so phones are turned away
 * from it. This is a convenience and no lock: a browser can say what it likes, and what protects Admin is the password
 * and the code.
 */
export function isPhone(userAgent: string | null | undefined): boolean {
  const agent = userAgent ?? "";
  // Tablets have room for Admin. Some of them say "Mobile" too.
  return /Mobi|iPhone|iPod|Windows Phone/i.test(agent) && !/iPad|Tablet/i.test(agent);
}
