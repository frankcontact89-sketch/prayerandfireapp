// The official website does not yet serve this receiver. Do not configure the
// verified receiver until the dedicated route has passed a live acceptance test.
export const officialPrivateInviteReceiver = "https://prayerandfire.org/invitation/";
export function resolvePrivateInviteReceiver(input?: string): string|undefined {
  return input === officialPrivateInviteReceiver ? officialPrivateInviteReceiver : undefined;
}
