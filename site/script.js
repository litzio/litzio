// Progressive touches only: the page reads the same with this file missing.
(() => {
  const compare = document.querySelector(".compare");
  const range = compare?.querySelector(".compare-range");
  if (compare && range) {
    const sync = () => compare.style.setProperty("--pos", `${range.value}%`);
    range.addEventListener("input", sync);
    sync();
  }

  const targets = document.querySelectorAll(".reveal");
  if (!("IntersectionObserver" in window)) return;
  // Blocks start hidden only once this script is certain to reveal them.
  document.documentElement.classList.add("js");
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("is-visible");
      observer.unobserve(entry.target);
    }
  }, { rootMargin: "0px 0px -10% 0px" });
  targets.forEach(target => observer.observe(target));
})();
