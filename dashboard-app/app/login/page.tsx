import { loginAction } from './actions';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  return (
    <div className="login-wrap">
      <form className="login-box" action={loginAction}>
        <div className="brand">
          lantern<span className="dot">.</span>
        </div>
        <p className="muted">Enter the dashboard password.</p>
        {error === '1' && <p className="err">Incorrect password.</p>}
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoFocus autoComplete="current-password" />
        <button type="submit">Sign in</button>
      </form>
    </div>
  );
}
