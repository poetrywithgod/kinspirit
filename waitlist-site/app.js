// The Kinspirit waitlist: a standalone page. It holds no part of the app, only a form that adds a name and email to the list.
(function () {
  'use strict'
  var SUPABASE_URL = 'https://mxdvsqmguhjdpoijmcxg.supabase.co'
  var SUPABASE_KEY = 'sb_publishable_5u2QYO-g6-FVzlCkW5tfKA_nNUBjKO0' // public by design; the database only lets visitors add to the list
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
  var $ = function (id) { return document.getElementById(id) }
  var device = 'android'

  function rpc(fn, body) {
    return fetch(SUPABASE_URL + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(function (r) {
      return r.text().then(function (t) {
        var data = null
        try { data = t ? JSON.parse(t) : null } catch (e) { /* not JSON */ }
        if (!r.ok) throw new Error((data && (data.message || data.error)) || 'http_' + r.status)
        return data
      })
    })
  }

  function showError(msg) {
    var e = $('error')
    e.textContent = msg
    e.hidden = !msg
  }

  document.querySelectorAll('#device .chip').forEach(function (b) {
    b.addEventListener('click', function () {
      device = b.getAttribute('data-v')
      document.querySelectorAll('#device .chip').forEach(function (o) {
        var on = o === b
        o.classList.toggle('on', on)
        o.setAttribute('aria-pressed', on ? 'true' : 'false')
      })
    })
  })

  $('form').addEventListener('submit', function (ev) {
    ev.preventDefault()
    var name = $('name').value.trim()
    var email = $('email').value.trim().toLowerCase()
    if (name.length < 2) return showError('Please enter your name.')
    if (!EMAIL_RE.test(email)) return showError('That email address does not look right.')
    showError('')
    if ($('website').value) return finish('ok') // a bot filled the hidden field: pretend, store nothing
    var go = $('go')
    go.disabled = true
    go.textContent = 'Joining…'
    var ref = new URLSearchParams(location.search).get('ref')
    rpc('join_waitlist', {
      p_name: name,
      p_email: email,
      p_phone: $('phone').value.trim() || null,
      p_country: $('country').value.trim() || null,
      p_device: device,
      p_source: ref || null,
    }).then(finish, function () {
      go.disabled = false
      go.textContent = 'Join the waitlist'
      showError('Could not join right now. Check your internet and try again.')
    })
  })

  function finish(result) {
    $('form').hidden = true
    $('done').hidden = false
    if (result === 'already') {
      $('done-title').textContent = "You're already on the list"
      $('done-text').textContent = 'That email is already signed up. We will be in touch when we launch.'
    }
    $('done').scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  $('share').addEventListener('click', function () {
    var link = location.origin + '/'
    var text = 'I joined the waitlist for Kinspirit, a new chat and calling app launching in 2027. Join too:'
    if (navigator.share) return navigator.share({ title: 'Kinspirit', text: text, url: link }).catch(function () {})
    if (navigator.clipboard) navigator.clipboard.writeText(text + ' ' + link).then(function () { $('share').textContent = 'Link copied' })
  })

  // Show the head count only once it is worth showing.
  rpc('waitlist_count', {}).then(function (n) {
    if (typeof n === 'number' && n >= 25) {
      $('count').textContent = n.toLocaleString() + ' people are already waiting'
      $('count').hidden = false
    }
  }, function () {})
})()
