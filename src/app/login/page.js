'use client';

import { useState } from 'react';
import styles from './login.module.css';

export default function LoginPage() {
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!password) {
      setError('Veuillez saisir le mot de passe.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Mot de passe incorrect.');
        setLoading(false);
        return;
      }

      const params = new URLSearchParams(window.location.search);
      const from = params.get('from');
      const target =
        from && from.startsWith('/') && !from.startsWith('//') ? from : '/';
      window.location.assign(target);
    } catch {
      setError('Impossible de contacter le serveur. Réessayez.');
      setLoading(false);
    }
  };

  return (
    <main className={styles.wrapper}>
      <div className={styles.card}>
        <div className={styles.iconCircle} aria-hidden="true">
          🔒
        </div>
        <h1 className={styles.title}>Accès privé</h1>
        <p className={styles.subtitle}>
          Entrez votre mot de passe pour accéder à GeekShelf.
        </p>

        <form onSubmit={handleSubmit} className={styles.form}>
          <label htmlFor="site-password-input" className={styles.label}>
            Mot de passe
          </label>
          <input
            id="site-password-input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className={styles.input}
            autoComplete="current-password"
            autoFocus
            disabled={loading}
          />

          {error && <div className={styles.error}>{error}</div>}

          <button type="submit" className={styles.submitBtn} disabled={loading}>
            {loading ? 'Connexion…' : 'Se connecter'}
          </button>
        </form>
      </div>
    </main>
  );
}
