import { useEffect } from "react";
import { useParams } from "react-router-dom";
export default function Unsubscribe() {
  const { token } = useParams();
  useEffect(() => {
    document.title = "Unsubscribe | Waddell Sound & Lights";
    let meta = document.querySelector('meta[name="robots"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "robots");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", "noindex, nofollow");
  }, []);
  if (!token || !/^[0-9a-f]{64}$/.test(token))
    return (
      <main className="p-8">
        <h1>Unsubscribe link unavailable</h1>
      </main>
    );
  return (
    <main className="mx-auto max-w-xl space-y-5 p-8">
      <h1 className="text-3xl">Unsubscribe from marketing outreach</h1>
      <p>
        Confirm to stop future marketing emails from Waddell Sound & Lights.
        This does not require an account.
      </p>
      <form action={`/api/outreach/unsubscribe/${token}`} method="post">
        <button className="rounded-xl bg-white px-5 py-3 text-black">
          Unsubscribe
        </button>
      </form>
    </main>
  );
}
