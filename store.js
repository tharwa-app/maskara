'use strict';
(() => {
  document.documentElement.classList.add('js');
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];

  const toggle = $('.menu-toggle');
  toggle?.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    $('#nav').classList.toggle('open', open);
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && toggle?.getAttribute('aria-expanded') === 'true') { toggle.click(); toggle.focus(); } });

  let timer;
  const toast = (text, ok = true) => {
    const t = $('.toast');
    t.textContent = text;
    t.className = `toast show ${ok ? '' : 'bad'}`;
    clearTimeout(timer);
    timer = setTimeout(() => t.classList.remove('show'), 3500);
  };

  $$('form[data-add]').forEach((form) => form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = $('button:not([type="button"])', form);
    button.disabled = true;
    try {
      const res = await fetch(form.action, { method: 'POST', headers: { Accept: 'application/json' }, body: new URLSearchParams(new FormData(form)) });
      // 409 = الكمية غير متاحة؛ الرسالة تأتي من الخادم
      const data = await res.json();
      toast(data.message, res.ok);
      const badge = $('[data-cart-count]');
      badge.textContent = data.count;
      badge.hidden = !data.count;
      $('.cartlink').setAttribute('aria-label', `سلة المشتريات، ${data.count} قطعة`);
    } catch {
      toast('تعذر الاتصال. تحقق من الإنترنت وحاول مجدداً.', false);
    } finally {
      button.disabled = false;
    }
  }));

  $$('.stepper').forEach((s) => {
    const input = $('input', s);
    $$('[data-step]', s).forEach((b) => b.addEventListener('click', () => {
      const min = Number(input.min) || 1;
      const max = Number(input.max) || 50;
      const next = Math.min(max, Math.max(min, (Number(input.value) || min) + Number(b.dataset.step)));
      if (next !== Number(input.value)) { input.value = next; input.dispatchEvent(new Event('change', { bubbles: true })); }
      else if (Number(b.dataset.step) > 0) toast(`أقصى كمية متاحة ${max}.`, false);
    }));
  });
  $$('form[data-auto]').forEach((f) => f.addEventListener('change', () => f.reportValidity() && f.submit()));

  const thumbs = $$('.thumbs button');
  thumbs.forEach((b) => b.addEventListener('click', () => {
    const img = $('#main-image');
    img.src = b.dataset.src;
    img.alt = b.dataset.alt;
    thumbs.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));

  $$('#buyform input[name="variant"]').forEach((radio) => radio.addEventListener('change', () => {
    const stock = Number(radio.dataset.stock);
    $('#price').textContent = radio.dataset.price;
    const was = $('#was');
    was.textContent = radio.dataset.was;
    was.hidden = !radio.dataset.was;
    const label = $('#stock');
    label.textContent = !stock ? 'نفدت الكمية' : stock <= 5 ? `متبقٍ ${stock} فقط` : 'متوفر';
    label.className = `stock ${!stock ? 'none' : stock <= 5 ? 'low' : 'ok'}`;
    const qty = $('#qty');
    qty.max = Math.max(1, Math.min(50, stock));
    if (Number(qty.value) > Number(qty.max)) qty.value = qty.max;
    const add = $('#addbtn');
    add.disabled = !stock;
    add.textContent = stock ? 'أضف إلى السلة' : 'غير متوفر';
  }));

  // التحقق من النماذج برسائل عربية (الخادم يعيد التحقق دائماً)
  const latin = (s) => s.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  const message = (el) => {
    if (el.hasAttribute('data-phone') && el.value) {
      const n = latin(el.value).replace(/[\s\-()]/g, '').replace(/^(\+20|0020)/, '0');
      el.setCustomValidity(/^01[0125]\d{8}$/.test(n) ? '' : 'phone');
    }
    const v = el.validity;
    if (v.valid) return '';
    if (v.valueMissing) return el.type === 'checkbox' ? 'يلزم الموافقة للمتابعة.' : 'هذا الحقل مطلوب.';
    if (v.customError) return 'أدخل رقم موبايل مصرياً صحيحاً من 11 رقماً.';
    if (v.typeMismatch) return 'أدخل بريداً إلكترونياً صحيحاً.';
    if (v.tooShort) return `اكتب ${el.minLength} أحرف على الأقل.`;
    return 'قيمة غير صحيحة.';
  };
  $$('form[data-validate]').forEach((form) => {
    form.noValidate = true;
    const show = (el) => {
      const text = message(el);
      el.setAttribute('aria-invalid', String(!!text));
      const box = el.closest('.field')?.querySelector('.error-text');
      if (box) { box.textContent = text; box.hidden = !text; }
      return text;
    };
    form.addEventListener('input', (e) => { if (e.target.getAttribute('aria-invalid') === 'true') show(e.target); });
    form.addEventListener('submit', (e) => {
      const bad = [...form.elements].filter((el) => el.willValidate && show(el));
      if (bad.length) { e.preventDefault(); bad[0].focus(); toast(message(bad[0]), false); return; }
      if (form.hasAttribute('data-once')) {
        const b = $('button:not([type="button"])', form);
        b.disabled = true; b.textContent = 'جارٍ الإرسال…';
      }
    });
  });
  addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

  const zone = $('form[data-once] #f-zone');
  zone?.addEventListener('change', async () => {
    const button = $('.summary button');
    button.disabled = true;
    try {
      const data = await (await fetch(`/checkout/quote?zone=${encodeURIComponent(zone.value)}`)).json();
      $('#totals').innerHTML = data.html;
      $('#expected').value = data.total;
    } catch {
      toast('تعذر تحديث الشحن. أعد اختيار المحافظة.', false);
    } finally { button.disabled = false; }
  });

  $('[data-print]')?.addEventListener('click', () => print());
  const filters = $('[data-filters]');
  if (filters && matchMedia('(max-width: 800px)').matches) filters.open = false;

  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const io = new IntersectionObserver((entries) => entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }));
    $$('.reveal').forEach((el) => { if (el.getBoundingClientRect().top > innerHeight) { el.classList.add('pre'); io.observe(el); } });
  }
})();
