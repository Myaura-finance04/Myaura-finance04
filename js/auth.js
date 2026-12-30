/* Aura Finance — Supabase Authentication module */
(function () {
  var cfg = window.AURA_CONFIG || {};
  var configured =
    typeof cfg.SUPABASE_URL === 'string' &&
    cfg.SUPABASE_URL.startsWith('https://') &&
    !cfg.SUPABASE_URL.includes('YOUR_PROJECT_ID') &&
    typeof cfg.SUPABASE_ANON_KEY === 'string' &&
    cfg.SUPABASE_ANON_KEY.length > 20 &&
    !cfg.SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_ANON_PUBLIC_KEY');

  window.AuraAuth = {
    configured: configured,
    client: null,
    user: null,
    mode: 'signin',

    init: function (onSignedIn, onSignedOut) {
      if (!configured || !window.supabase) {
        var warn = document.getElementById('configWarning');
        if (warn) warn.style.display = 'block';
        onSignedOut();
        return;
      }

      this.client = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });

      var self = this;
      this.client.auth.getSession().then(function (res) {
        var session = res && res.data ? res.data.session : null;
        if (session && session.user) {
          self.user = session.user;
          onSignedIn(session.user);
        } else {
          self.user = null;
          onSignedOut();
        }
      }).catch(function () {
        onSignedOut();
      });

      this.client.auth.onAuthStateChange(function (_event, session) {
        if (session && session.user) {
          var changed = !self.user || self.user.id !== session.user.id;
          self.user = session.user;
          if (changed) onSignedIn(session.user);
        } else {
          self.user = null;
          onSignedOut();
        }
      });
    },

    setMode: function (mode) {
      this.mode = mode;
      var signInTab = document.getElementById('authTabSignIn');
      var signUpTab = document.getElementById('authTabSignUp');
      var nameWrap = document.getElementById('authNameWrap');
      var pwdWrap = document.getElementById('authPasswordWrap');
      var submitBtn = document.getElementById('authSubmitBtn');
      var forgotBtn = document.getElementById('forgotPasswordBtn');
      var status = document.getElementById('authStatus');

      status.textContent = '';
      status.className = 'status';

      if (mode === 'signup') {
        signInTab.classList.remove('active');
        signInTab.setAttribute('aria-selected', 'false');
        signUpTab.classList.add('active');
        signUpTab.setAttribute('aria-selected', 'true');
        nameWrap.style.display = 'flex';
        pwdWrap.style.display = 'flex';
        submitBtn.textContent = 'Create Account';
        forgotBtn.style.display = 'none';
        document.getElementById('authPasswordInput').setAttribute('autocomplete', 'new-password');
      } else if (mode === 'reset') {
        signInTab.classList.remove('active');
        signUpTab.classList.remove('active');
        nameWrap.style.display = 'none';
        pwdWrap.style.display = 'none';
        submitBtn.textContent = 'Send reset link';
        forgotBtn.style.display = 'none';
      } else {
        signInTab.classList.add('active');
        signInTab.setAttribute('aria-selected', 'true');
        signUpTab.classList.remove('active');
        signUpTab.setAttribute('aria-selected', 'false');
        nameWrap.style.display = 'none';
        pwdWrap.style.display = 'flex';
        submitBtn.textContent = 'Sign In';
        forgotBtn.style.display = 'inline';
        document.getElementById('authPasswordInput').setAttribute('autocomplete', 'current-password');
      }
    },

    submit: async function () {
      var status = document.getElementById('authStatus');
      var btn = document.getElementById('authSubmitBtn');
      if (!this.configured || !this.client) {
        status.className = 'status err';
        status.textContent = 'Supabase is not configured yet. Update js/config.js first.';
        return;
      }

      var email = (document.getElementById('authEmailInput').value || '').trim();
      var password = document.getElementById('authPasswordInput').value || '';
      var fullName = (document.getElementById('authNameInput').value || '').trim();

      if (!email) {
        status.className = 'status err';
        status.textContent = 'Enter your email address.';
        return;
      }

      btn.disabled = true;
      status.className = 'status';
      status.textContent = 'Please wait…';

      try {
        if (this.mode === 'reset') {
          var resetRes = await this.client.auth.resetPasswordForEmail(email, {
            redirectTo: window.location.origin + window.location.pathname
          });
          if (resetRes.error) throw resetRes.error;
          status.className = 'status ok';
          status.textContent = 'Password reset link sent. Check your email inbox.';
          return;
        }

        if (password.length < 6) {
          throw new Error('Password must be at least 6 characters.');
        }

        if (this.mode === 'signup') {
          var upRes = await this.client.auth.signUp({
            email: email,
            password: password,
            options: {
              data: { full_name: fullName }
            }
          });
          if (upRes.error) throw upRes.error;
          if (upRes.data && upRes.data.session) {
            status.className = 'status ok';
            status.textContent = 'Account created! Loading your dashboard…';
          } else {
            status.className = 'status ok';
            status.textContent = 'Account created! Check your email to confirm, then sign in.';
          }
        } else {
          var inRes = await this.client.auth.signInWithPassword({
            email: email,
            password: password
          });
          if (inRes.error) throw inRes.error;
          status.className = 'status ok';
          status.textContent = 'Signed in!';
        }
      } catch (err) {
        status.className = 'status err';
        status.textContent = err && err.message ? err.message : String(err);
      } finally {
        btn.disabled = false;
      }
    },

    signInWithGoogle: async function () {
      var status = document.getElementById('authStatus');
      if (!this.configured || !this.client) {
        status.className = 'status err';
        status.textContent = 'Supabase is not configured yet. Update js/config.js first.';
        return;
      }
      try {
        var res = await this.client.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: window.location.origin + window.location.pathname }
        });
        if (res.error) throw res.error;
      } catch (err) {
        status.className = 'status err';
        status.textContent = err && err.message ? err.message : 'Google sign-in failed.';
      }
    },

    signOut: async function () {
      if (!this.client) return;
      await this.client.auth.signOut();
    }
  };
})();
