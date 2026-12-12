// Visual layer for the OTP field only. No API calls; #otp.value stays the source of truth.
(() => {
    const otp = document.getElementById('otp');
    const button = document.getElementById('verifyBtn');
    const boxes = [...document.querySelectorAll('.otp span')];
    const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    const clean = (text) => text.replace(/\D/g, '').slice(0, 6);

    function render() {
        const value = otp.value;
        boxes.forEach((box, i) => {
            box.textContent = value[i] || '';
            box.classList.toggle('active', i === Math.min(value.length, 5));
        });
        button.classList.toggle('incomplete', value.length < 6);
    }

    // Redraw when another script sets the value (for example, clearing it).
    Object.defineProperty(otp, 'value', {
        get: () => native.get.call(otp),
        set: (v) => { native.set.call(otp, v); render(); }
    });

    otp.addEventListener('input', () => { otp.value = clean(otp.value); });
    otp.addEventListener('paste', (event) => {
        event.preventDefault();
        otp.value = clean(event.clipboardData.getData('text'));
        otp.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const toEnd = () => otp.setSelectionRange(otp.value.length, otp.value.length);
    otp.addEventListener('focus', toEnd);
    otp.addEventListener('click', toEnd);
    render();
})();