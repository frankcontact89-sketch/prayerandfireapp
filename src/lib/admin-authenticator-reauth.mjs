// No second password store or account selection: reauthenticate only the
// already server-verified owner's email against the existing Auth client.
export async function confirmOwnerPassword(auth, owner, password, current) {
  if (!owner || !password || !current()) return false;
  const { data, error } = await auth.getUser();
  const user = data?.user;
  if (!current() || error || user?.id !== owner || !user.email || user.is_anonymous) return false;
  const result = await auth.signInWithPassword({ email: user.email, password });
  return current() && !result.error && result.data?.user?.id === owner &&
    result.data?.session?.user?.id === owner;
}

export function keepAdminEnrollmentStep(event, owner, nextUserId) {
  // Preserve only the visual setup step. All of these events still relock,
  // clear PIN/OTP input and invalidate in-flight PIN operations.
  return Boolean(owner && owner === nextUserId &&
    ["SIGNED_IN", "TOKEN_REFRESHED", "MFA_CHALLENGE_VERIFIED"].includes(event));
}
