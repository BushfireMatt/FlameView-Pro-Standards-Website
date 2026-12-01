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
})();
