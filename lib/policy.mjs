// Deliberately independent from the existing, broader MATHCOOL_RELEASE flag.
// No account, JWT, MySQL, consent, analytics or provider configuration is read.
export function guestEnabled(env=process.env){
  if(env.VERCEL_ENV==='production') return env.MATHCOOL_GUEST_SQL_RELEASE==='1';
  if(env.MATHCOOL_GUEST_SQL_RELEASE!==undefined) return env.MATHCOOL_GUEST_SQL_RELEASE==='1';
  return env.VERCEL_ENV==='preview';
}
