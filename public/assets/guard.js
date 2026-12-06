async function requireSession() {
  const response = await fetch("/manifest.json", {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (response.status === 401) {
    const next = `${location.pathname}${location.search}`;
    location.replace(`/login?next=${encodeURIComponent(next)}`);
  }
}

requireSession();
window.addEventListener("pageshow", (event) => {
  if (event.persisted) requireSession();
});
