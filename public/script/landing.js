// Slideshow and reveals. Theme toggle stays in index_script.js.
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
window.lucide?.createIcons();

const show = document.querySelector('.show');
const slides = [...show.querySelectorAll('.slide')];
const dots = [...show.querySelectorAll('.dots button')];
const pauseBtn = show.querySelector('.pause');
let index = 0, timer, hovered = false, visible = true, stopped = still;

function schedule() {
    clearTimeout(timer);
    const keyboard = show.contains(document.activeElement) && document.activeElement.matches(':focus-visible');
    if (stopped || hovered || keyboard || !visible || document.hidden) return;
    timer = setTimeout(() => go(index + 1), 4500);
}
function go(next) {
    index = (next + slides.length) % slides.length;
    slides.forEach((s, i) => { s.classList.toggle('active', i === index); s.inert = i !== index; });
    dots.forEach((d, i) => d.setAttribute('aria-current', i === index));
    schedule();
}
function label() { pauseBtn.textContent = stopped ? 'Play' : 'Pause'; }

show.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => go(index + Number(b.dataset.step))));
dots.forEach((d, i) => (d.onclick = () => go(i)));
pauseBtn.onclick = () => { stopped = !stopped; label(); schedule(); };
show.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { hovered = true; schedule(); } });
show.addEventListener('pointerleave', () => { hovered = false; schedule(); });
show.addEventListener('focusin', schedule);
show.addEventListener('focusout', () => setTimeout(schedule));
document.addEventListener('visibilitychange', schedule);

// Swipe on touch screens
let startX = null;
const area = show.querySelector('.slides');
area.style.touchAction = 'pan-y';
area.addEventListener('pointerdown', (e) => (startX = e.pointerType === 'touch' ? e.clientX : null));
area.addEventListener('pointerup', (e) => {
    if (startX !== null && Math.abs(e.clientX - startX) > 40) go(index + (e.clientX < startX ? 1 : -1));
    startX = null;
});

new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; schedule(); }, { threshold: 0.25 }).observe(show);
label();
go(0);

if (!still) {
    document.documentElement.classList.add('js');
    const reveal = new IntersectionObserver((entries) => entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add('in'); reveal.unobserve(e.target); }
    }), { threshold: 0.15 });
    document.querySelectorAll('[data-reveal]').forEach((el) => reveal.observe(el));
}