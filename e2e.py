"""اختبار رحلات المستخدم في متصفح حقيقي. شغّل الخادم على قاعدة بيانات تجريبية ثم: python3 test/e2e.py"""
import os, re, sys, io, sqlite3
from playwright.sync_api import sync_playwright

BASE = os.environ.get('BASE', 'http://localhost:3111')
DB = os.path.join(os.environ.get('DATA_DIR', '/tmp/shahd-test'), 'store.db')
PASSWORD = os.environ.get('ADMIN_PASSWORD', 'test-password-123')
SHOTS = os.environ.get('SHOTS', '/tmp/shots'); os.makedirs(SHOTS, exist_ok=True)
failures, errors, passed = [], [], 0

def check(cond, name):
    global passed
    if cond: passed += 1
    else: failures.append(name); print('FAIL', name)

def q(sql, *a):
    with sqlite3.connect(DB) as c: return c.execute(sql, a).fetchone()

def watch(page):
    page.on('console', lambda m: errors.append(f'{page.url}: {m.text}') if m.type in ('error', 'warning') and not re.search(r'status of (409|422|404|401)', m.text) else None)
    page.on('pageerror', lambda e: errors.append(f'{page.url}: {e}'))

def overflow(page): return page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 1280, 'height': 900}, locale='ar-EG')
    page = ctx.new_page(); watch(page)

    # ---- التصفح والبحث والتصفية
    page.goto(BASE + '/')
    check(page.locator('html').get_attribute('dir') == 'rtl', 'rtl')
    page.wait_for_load_state('networkidle')
    page.screenshot(path=f'{SHOTS}/home.png')
    page.evaluate("document.querySelectorAll('img').forEach(i=>i.loading='eager')"); page.wait_for_load_state('networkidle')
    page.screenshot(path=f'{SHOTS}/home-full.png', full_page=True)
    broken = page.evaluate("[...document.images].filter(i=>!i.complete||!i.naturalWidth).map(i=>i.src)")
    check(not broken, f'no broken images {broken}')
    page.fill('#hq', 'طحينه'); page.press('#hq', 'Enter'); page.wait_for_load_state()
    check(page.locator('.card').count() == 4, f"arabic search normalisation ({page.locator('.card').count()})")
    page.goto(BASE + '/products?sort=price-asc&min=100&max=200')
    prices = [float(t.replace(',', '').split()[0]) for t in page.locator('.card:not(.soldout) .price strong').all_inner_texts()]
    check(prices and prices == sorted(prices) and all(100 <= x <= 200 for x in prices), f'price filter+sort {prices}')
    page.goto(BASE + '/products?min=500&max=100'); check('الحد الأدنى أكبر' in page.content(), 'bad range message')
    page.goto(BASE + '/products?q=zzzz'); check('لا توجد منتجات مطابقة' in page.content(), 'empty search state')
    page.goto(BASE + '/products'); check(page.locator('.pages a').count() == 2, 'pagination')
    page.screenshot(path=f'{SHOTS}/products.png')

    # ---- سلة فارغة
    page.goto(BASE + '/cart'); check('سلتك فارغة' in page.content(), 'empty cart')
    page.goto(BASE + '/checkout'); check(page.url.endswith('/cart'), 'checkout blocked when empty')

    # ---- منتج نافد
    vid_out = q("SELECT v.id FROM variants v JOIN products p ON p.id=v.product_id WHERE p.name='زيت حبة البركة' LIMIT 1")[0]
    slug_out = q("SELECT slug FROM products WHERE name='زيت حبة البركة'")[0]
    page.goto(f'{BASE}/product/{slug_out}'); check(page.locator('#addbtn').is_disabled(), 'sold out button disabled')
    r = page.request.post(BASE + '/cart/add', form={'variant': str(vid_out), 'qty': '1'}, headers={'Accept': 'application/json'})
    check(r.status == 409, 'server rejects sold-out add')
    r = page.request.post(BASE + '/cart/add', form={'variant': '1', 'qty': '-5'}, headers={'Accept': 'application/json'})
    check(r.status == 409, 'server rejects negative qty')
    r = page.request.post(BASE + '/cart/add', form={'variant': '1', 'qty': '1'}, headers={'Origin': 'https://evil.example'})
    check(r.status == 403, 'cross-origin post rejected')

    # ---- صفحة المنتج
    slug = q("SELECT slug FROM products WHERE name='عسل السدر الجبلي'")[0]
    page.goto(f'{BASE}/product/{slug}')
    check(page.locator('.thumbs button').count() == 3, 'three images')
    page.locator('.thumbs button').nth(1).click(); check(page.locator('#main-image').get_attribute('src').endswith('-2.svg'), 'gallery switch')
    page.locator('.thumbs button').nth(0).click()
    page.locator('.variant', has_text='500 جم').click(); check(page.locator('#price').inner_text().startswith('330'), 'variant price')
    page.locator('#buyform [data-step="1"]').click(); check(page.input_value('#qty') == '2', 'stepper')
    page.screenshot(path=f'{SHOTS}/product.png')
    page.click('#addbtn'); page.wait_for_selector('.toast.show')
    check(page.locator('[data-cart-count]').inner_text() == '2', 'badge after add')
    page.locator('.variant', has_text='1 كجم').click()  # المخزون 7
    page.fill('#qty', '7'); page.click('#addbtn'); page.wait_for_timeout(400)
    page.click('#addbtn'); page.wait_for_timeout(500)
    check('المتاح 7 فقط' in page.locator('.toast').inner_text(), 'cannot exceed stock')

    # ---- السلة
    page.goto(BASE + '/cart')
    total = lambda: float(page.locator('.summary .total dd').inner_text().replace(',', '').split()[0])
    check(total() == 2*330 + 7*620, f'subtotal {total()}')
    line = page.locator('.line', has_text='1 كجم')
    with page.expect_navigation(): line.locator('[data-step="-1"]').click()
    check(total() == 2*330 + 6*620, 'update qty')
    with page.expect_navigation(): page.locator('.line', has_text='1 كجم').locator('button.danger').click()
    check(total() == 660 and page.locator('.line').count() == 1, 'remove line')

    # ---- كود خصم من لوحة التحكم
    admin = browser.new_context(viewport={'width': 1280, 'height': 900}).new_page(); watch(admin)
    admin.goto(BASE + '/admin'); check('/admin/login' in admin.url, 'admin protected')
    admin.fill('#a-username', 'admin'); admin.fill('#a-password', 'wrong-password'); admin.click('button.btn')
    check('غير صحيحة' in admin.content(), 'bad login')
    admin.fill('#a-username', 'admin'); admin.fill('#a-password', PASSWORD); admin.click('button.btn'); admin.wait_for_load_state()
    check(admin.url == BASE + '/admin', 'login')
    admin.goto(BASE + '/admin/discounts')
    admin.fill('#a-code', 'ahlan10'); admin.fill('#a-value', '10'); admin.fill('#a-min', '300'); admin.click('text=إنشاء الكود')
    check('تم إنشاء الكود' in admin.content(), 'create coupon')

    page.fill('#code', 'NOPE'); page.click('.coupon button'); page.wait_for_load_state(); check('غير صحيح' in page.content(), 'bad coupon')
    page.fill('#code', 'AHLAN10'); page.click('.coupon button'); page.wait_for_load_state()
    check(total() == 594, f'coupon 10% {total()}')
    with page.expect_navigation(): page.select_option('#f-zone', label='القاهرة')
    check(total() == 644, f'shipping {total()}')
    page.screenshot(path=f'{SHOTS}/cart.png', full_page=True)

    # ---- الدفع
    page.click('text=إتمام الطلب'); page.wait_for_load_state()
    page.click('button:has-text("تأكيد الطلب")')
    check(page.url.endswith('/checkout') and page.locator('[aria-invalid="true"]').count() >= 4, 'client validation')
    page.fill('#f-name', 'منى عبد الرحمن'); page.fill('#f-phone', '12345'); page.fill('#f-city', 'مدينة نصر')
    page.fill('#f-address', 'شارع الطيران، عمارة 12، الدور الثالث'); page.check('input[name="agree"]')
    page.click('button:has-text("تأكيد الطلب")'); check('موبايل' in page.locator('#e-phone').inner_text(), 'phone message')
    bad = page.request.post(BASE + '/checkout', form={'key': 'k1', 'name': '', 'phone': '1'})
    check(bad.status == 422, 'server validation')
    page.fill('#f-phone', '٠١٠١٢٣٤٥٦٧٨')  # أرقام عربية
    page.select_option('#f-zone', label='أسوان'); page.wait_for_timeout(600)
    check(total() == 694, f'live shipping in checkout {total()}')
    page.screenshot(path=f'{SHOTS}/checkout.png', full_page=True)
    stock_before = q('SELECT stock FROM variants WHERE id=2')[0]
    page.click('button:has-text("تأكيد الطلب")'); page.wait_for_url('**/order/*')
    check('تم استلام طلبك' in page.content(), 'confirmation')
    page.screenshot(path=f'{SHOTS}/confirmation.png', full_page=True)
    order = q('SELECT number,subtotal,discount,shipping,total,phone,id FROM orders ORDER BY id DESC LIMIT 1')
    check(order[1:6] == (66000, 6600, 10000, 69400, '01012345678'), f'stored amounts {order}')
    check(q('SELECT stock FROM variants WHERE id=2')[0] == stock_before - 2, 'stock decremented')
    page.goto(BASE + '/cart'); check('سلتك فارغة' in page.content(), 'cart cleared')

    # ---- نفاد المخزون بين السلة والتأكيد
    page.request.post(BASE + '/cart/add', form={'variant': '3', 'qty': '5'})
    page.goto(BASE + '/checkout')
    page.fill('#f-name', 'سارة محمد'); page.fill('#f-phone', '01112345678'); page.fill('#f-city', 'المعادي'); page.fill('#f-address', 'شارع 9، عمارة 4، شقة 2'); page.check('input[name="agree"]')
    with sqlite3.connect(DB) as c: c.execute('UPDATE variants SET stock=2 WHERE id=3')
    n = q('SELECT COUNT(*) FROM orders')[0]
    page.click('button:has-text("تأكيد الطلب")'); page.wait_for_load_state('networkidle')
    check('عُدّلت كمية' in page.content() and q('SELECT COUNT(*) FROM orders')[0] == n and q('SELECT stock FROM variants WHERE id=3')[0] == 2, 'stale stock blocks order')

    # ---- إدارة الطلب والتقييم
    admin.goto(BASE + f'/admin/orders/{order[6]}')
    for label in ('تحديد: مؤكد', 'تحديد: تم الشحن', 'تحديد: تم التسليم'):
        admin.click(f'button:has-text("{label}")'); admin.wait_for_load_state()
    check(q('SELECT status FROM orders WHERE id=?', order[6])[0] == 'delivered', 'order flow')
    page.goto(f'{BASE}/product/{slug}'); page.click('.review-form summary')
    page.fill('#f-name', 'منى'); page.fill('#f-order', order[0]); page.fill('.review-form #f-phone', '01012345678'); page.select_option('#rating', '5'); page.fill('#f-comment', 'وصل الطلب سليماً والطعم ممتاز.')
    page.click('button:has-text("إرسال التقييم")'); page.wait_for_load_state()
    check('بعد المراجعة' in page.content() and 'وصل الطلب سليماً' not in page.content(), 'review pending')
    admin.goto(BASE + '/admin/reviews'); admin.click('button:has-text("نشر")'); admin.wait_for_load_state()
    page.goto(f'{BASE}/product/{slug}'); check('وصل الطلب سليماً' in page.content(), 'review published')

    # ---- إلغاء يعيد المخزون
    page.context.clear_cookies()
    page.request.post(BASE + '/cart/add', form={'variant': '4', 'qty': '2'})
    before = q('SELECT stock FROM variants WHERE id=4')[0]
    page.goto(BASE + '/checkout')
    page.fill('#f-name', 'أحمد علي'); page.fill('#f-phone', '01212345678'); page.select_option('#f-zone', label='الجيزة'); page.fill('#f-city', 'الدقي'); page.fill('#f-address', 'شارع التحرير، عمارة 20'); page.check('input[name="agree"]'); page.wait_for_timeout(500)
    page.click('button:has-text("تأكيد الطلب")'); page.wait_for_url('**/order/*')
    oid = q('SELECT MAX(id) FROM orders')[0]
    admin.goto(BASE + f'/admin/orders/{oid}'); admin.on('dialog', lambda d: d.accept()); admin.click('button:has-text("إلغاء الطلب")'); admin.wait_for_load_state()
    check(q('SELECT stock FROM variants WHERE id=4')[0] == before, 'cancel restocks')

    # ---- إضافة وتعديل وحذف منتج مع صورة
    admin.goto(BASE + '/admin/products/new')
    admin.fill('#a-name', 'خل تفاح طبيعي'); admin.fill('#a-summary', 'خل غير مصفى.'); admin.fill('#a-description', 'خل تفاح للسلطات.')
    admin.fill('[name=v_label_0]', '500 مل'); admin.fill('[name=v_price_0]', '0'); admin.fill('[name=v_stock_0]', '-3'); admin.click('button:has-text("حفظ المنتج")')
    check('أكبر من صفر' in admin.content() and 'صفراً أو أكثر' in admin.content(), 'admin rejects zero price / negative stock')
    admin.fill('[name=v_price_0]', '75'); admin.fill('[name=v_stock_0]', '10'); admin.click('button:has-text("حفظ المنتج")'); admin.wait_for_load_state()
    check('تم حفظ المنتج' in admin.content(), 'create product')
    from PIL import Image
    buf = io.BytesIO(); Image.new('RGB', (2000, 1500), (180, 120, 40)).save(buf, 'PNG')
    with admin.expect_navigation(): admin.set_input_files('#upload', files=[{'name': 'a.png', 'mimeType': 'image/png', 'buffer': buf.getvalue()}])
    img = q("SELECT path FROM product_images WHERE path LIKE '/uploads/%'")
    check(img and img[0].endswith('.webp'), f'upload converted {img}')
    check(img and Image.open(io.BytesIO(page.request.get(BASE + img[0]).body())).size == (1200, 900), 'image resized and served')
    # رفع السعر ثم "تخفيضه" لا يصنع خصماً وهمياً
    admin.fill('[name=v_price_0]', '150'); admin.fill('[name=v_sale_0]', '75'); admin.click('button:has-text("حفظ المنتج")'); admin.wait_for_load_state()
    s = q("SELECT slug FROM products WHERE name='خل تفاح طبيعي'")[0]
    page.goto(f'{BASE}/product/{s}'); check(page.locator('#was').is_hidden(), 'no fake discount')
    pid = q("SELECT id FROM products WHERE name='خل تفاح طبيعي'")[0]
    admin.goto(f'{BASE}/admin/products/{pid}'); admin.click('button:has-text("حذف المنتج")'); admin.wait_for_load_state()
    check(page.goto(f'{BASE}/product/{s}').status == 404, 'delete product')

    # ---- النماذج
    page.goto(BASE + '/contact'); page.click('button:has-text("إرسال")'); check(page.locator('[aria-invalid="true"]').count() == 4, 'contact validation')
    page.fill('#f-name', 'كريم'); page.fill('#f-contact', 'karim@example.com'); page.fill('#f-subject', 'استفسار'); page.fill('#f-body', 'هل يتوفر توصيل سريع للقاهرة؟'); page.click('button:has-text("إرسال")'); page.wait_for_load_state()
    check('وصلتنا رسالتك' in page.content(), 'contact sent')
    page.goto(BASE + '/'); page.fill('#nl-email', 'bad'); page.click('.newsletter button'); check(page.url == BASE + '/', 'newsletter invalid')
    page.fill('#nl-email', 'a@example.com'); page.click('.newsletter button'); page.wait_for_load_state(); check('تم اشتراكك' in page.content(), 'newsletter')

    # ---- لوحة التحكم + كل الروابط
    admin.goto(BASE + '/admin'); admin.screenshot(path=f'{SHOTS}/admin.png', full_page=True)
    for u in ('orders', 'products', 'categories', 'customers', 'customers/1', 'discounts', 'reviews', 'messages', 'subscribers', 'shipping', 'settings', 'products/1'):
        check(admin.goto(f'{BASE}/admin/{u}').status == 200, 'admin ' + u)
    for u, label in (('categories', 'حفظ'), ('shipping', 'حفظ'), ('settings', 'حفظ الإعدادات')):
        admin.goto(f'{BASE}/admin/{u}'); admin.locator(f'button:has-text("{label}")').first.click(); admin.wait_for_load_state()
        check(admin.locator('.alert.success').count() == 1, 'save ' + u)
    seen, queue = set(), [BASE + '/']
    while queue and len(seen) < 150:
        u = queue.pop()
        if u in seen: continue
        seen.add(u)
        res = page.goto(u)
        check(res.status == 200, f'link {res.status} {u}')
        for h in page.eval_on_selector_all('a[href]', 'a=>a.map(x=>x.href)'):
            h = h.split('#')[0]
            if h.startswith(BASE) and '/admin' not in h: queue.append(h)
    print('crawled', len(seen))

    # ---- الجوال
    m = browser.new_context(viewport={'width': 360, 'height': 780}, is_mobile=True, has_touch=True, locale='ar-EG').new_page(); watch(m)
    m.request.post(BASE + '/cart/add', form={'variant': '1', 'qty': '1'})
    for u, name in (('/', 'home'), ('/products', 'products'), (f'/product/{slug}', 'product'), ('/cart', 'cart'), ('/checkout', 'checkout'), ('/contact', 'contact'), ('/shipping-policy', 'ship')):
        m.goto(BASE + u); m.wait_for_load_state('networkidle')
        check(overflow(m) <= 0, f'no horizontal overflow {u} {overflow(m)}')
        m.screenshot(path=f'{SHOTS}/m-{name}.png')
    m.goto(BASE + '/'); m.click('.menu-toggle'); check(m.locator('#nav').is_visible(), 'mobile menu')

print(f'passed={passed} failed={len(failures)} console={len(errors)}')
for e in errors[:15]: print('CONSOLE', e)
sys.exit(1 if failures or errors else 0)
