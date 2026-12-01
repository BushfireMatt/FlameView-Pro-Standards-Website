(function () {
  'use strict';

  // Enquiries go to the licensing server (shared with FlameView Pro GIS), which
  // lists them in the admin panel (Enquiries) tagged "fvp_standards".
  var CONTACT_ENDPOINT = 'https://api.flameviewprogis.com.au/api/contact';

  var navbar = document.getElementById('navbar');
  function onScroll() { navbar.classList.toggle('scrolled', window.scrollY > 40); }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  var toggle = document.getElementById('navToggle');
  var links = document.getElementById('navLinks');
  toggle.addEventListener('click', function () { links.classList.toggle('open'); });
  links.querySelectorAll('a').forEach(function (a) {
    a.addEventListener('click', function () { links.classList.remove('open'); });
  });

  document.querySelectorAll('.faq-q').forEach(function (q) {
    q.addEventListener('click', function () { q.parentElement.classList.toggle('open'); });
  });

  // ── Buy (Stripe). The server says when card sales are switched on and the
  // price; until then the pricing box keeps saying "coming soon".
  var API = 'https://api.flameviewprogis.com.au';
  fetch(API + '/api/standards/buy-info')
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (info) {
      if (!info || !info.enabled) return;
      document.getElementById('priceText').hidden = true;
      document.getElementById('buyBox').hidden = false;
      document.getElementById('priceAmount').textContent = info.price || '';
    })
    .catch(function () {});
  var buyBtn = document.getElementById('buyBtn');
  buyBtn.addEventListener('click', function () {
    var bm = document.getElementById('buyMsg');
    buyBtn.disabled = true; buyBtn.textContent = 'Opening secure payment...'; bm.textContent = ''; bm.className = 'form-msg';
    fetch(API + '/api/standards/checkout', { method: 'POST' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.url) { window.location.href = d.url; return; }
        throw new Error((d && d.error) || 'failed');
      })
      .catch(function (e) {
        bm.textContent = (e && e.message && e.message !== 'failed') ? e.message
          : "Sorry, the payment page didn't open. Please try again, or email support@flameviewpro.com.au.";
        bm.classList.add('bad');
        buyBtn.disabled = false; buyBtn.textContent = 'Buy now';
      });
  });

  var form = document.getElementById('contactForm');
  var msg = document.getElementById('formMsg');
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = document.getElementById('name').value.trim();
    var email = document.getElementById('email').value.trim();
    msg.className = 'form-msg';
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      msg.textContent = 'Please enter your name and a valid email address.';
      msg.classList.add('bad');
      return;
    }
    var btn = form.querySelector('button[type="submit"]');
    btn.disabled = true; btn.textContent = 'Sending...';
    var data = {
      name: name,
      email: email,
      interest: 'fvp_standards',
      message: document.getElementById('message').value.trim(),
      qualify: {
        industry: document.getElementById('role').value,   // shown as "industry" in admin Enquiries
        company: document.getElementById('company').value.trim()
      }
    };
    fetch(CONTACT_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res && res.success) {
          form.reset();
          msg.textContent = "Thanks, we've got your details and will be in touch.";
          msg.classList.add('ok');
          btn.textContent = 'Sent';
        } else {
          throw new Error((res && res.error) || 'failed');
        }
      })
      .catch(function () {
        msg.textContent = 'Sorry, that didn\'t send. Please email support@flameviewpro.com.au instead.';
        msg.classList.add('bad');
        btn.disabled = false; btn.textContent = 'Send';
      });
  });

  // ── Visitor counter (CounterAPI v2, same workspace as the FlameView Pro sites) ──
  // Counts each browser session once; later page loads in the session only read the total.
  var counterEl = document.getElementById('visitorCount');
  if (counterEl) {
    var counterUrl = 'https://api.counterapi.dev/v2/flameviewpro/balcheckcompare-website-visits';
    var counted = false;
    try { counted = sessionStorage.getItem('bccVisitCounted') === '1'; } catch (e) {}
    // unique tag per call: the service's network caches identical requests, which would drop counts
    var noCache = '?t=' + Date.now() + Math.floor(Math.random() * 1e6);
    fetch((counted ? counterUrl : counterUrl + '/up') + noCache, { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (body) {
        try { sessionStorage.setItem('bccVisitCounted', '1'); } catch (e) {}
        var n = body && body.data && body.data.up_count;
        if (typeof n === 'number' && n > 0) counterEl.textContent = n.toLocaleString();
      })
      .catch(function () {});
  }
})();
