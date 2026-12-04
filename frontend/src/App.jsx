import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock3,
  Copy,
  ExternalLink,
  Info,
  Link2,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  Mail,
  Pause,
  Play,
  Plus,
  Tag,
  Trash2,
  ToggleLeft,
  ToggleRight,
  X,
} from 'lucide-react';
import {
  HashRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { api, clearToken, gatewayUrl, getToken, setToken, takeNotice } from './api.js';
import { frontendConfig } from './config.js';
import {
  durationFromNow,
  formatDuration,
  normalizeCampaign,
  normalizeEmail,
  normalizeUrl,
  ttlSeconds,
  validateCampaign,
  validateDays,
  validateEmail,
  validatePassword,
  validateTtl,
  validateUrl,
} from './validation.js';

const PAGE_LIMIT = 20;
const CHART_COLORS = ['#154e59', '#657173', '#929a9a', '#b8bfbd', '#d5d9d7'];

function ProtectedRoute({ children }) {
  return getToken() ? children : <Navigate to="/login" replace />;
}

function AppLayout({ children }) {
  const location = useLocation();
  const showNav = location.pathname !== '/login' && location.pathname !== '/register';

  return (
    <div className="app-shell">
      {showNav && (
        <nav className="top-nav">
          <Link className="brand" to="/dashboard"><Link2 size={19} aria-hidden="true" />Enlaces</Link>
          <div className="nav-links" aria-label="Navegación principal">
            <Link to="/dashboard"><Link2 size={16} aria-hidden="true" />Mis enlaces</Link>
            <Link to="/campaigns"><BarChart3 size={16} aria-hidden="true" />Campañas</Link>
          </div>
        </nav>
      )}
      <main className={showNav ? 'page-container' : 'auth-container'}>{children}</main>
      <footer>Acortador de enlaces · Analítica de campañas</footer>
    </div>
  );
}

function AuthPage({ mode }) {
  const isRegister = mode === 'register';
  const navigate = useNavigate();
  const location = useLocation();
  const [values, setValues] = useState({ email: '', password: '' });
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fieldErrors = {
    email: validateEmail(values.email),
    password: validatePassword(values.password),
  };
  const hasErrors = Object.values(fieldErrors).some(Boolean);

  useEffect(() => {
    const nextNotice = takeNotice() || location.state?.notice;
    if (nextNotice) setNotice(nextNotice);
  }, [location.key, location.state]);

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitted(true);
    if (hasErrors) return;
    setError('');
    setBusy(true);
    const email = normalizeEmail(values.email);
    const { password } = values;

    try {
      if (isRegister) {
        await api.register({ email, password });
      }
      const { token } = await api.login({ email, password });
      setToken(token);
      navigate('/dashboard', { replace: true });
    } catch (requestError) {
      setError(requestError.message || 'No se pudo completar la solicitud.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`auth-card card ${isRegister ? 'register' : 'login'}`}>
      <div className="eyebrow">ACORTADOR DE URL</div>
      <h1>{isRegister ? 'Crea tu cuenta' : 'Bienvenido de nuevo'}</h1>
      <p className="muted">
        {isRegister ? 'Regístrate para administrar tus enlaces y campañas.' : 'Inicia sesión para continuar.'}
      </p>
      {notice && <div className="notice" role="status">{notice}</div>}
      {error && <ErrorMessage message={error} />}
      <form className="form-stack" onSubmit={handleSubmit}>
        <label htmlFor="auth-email">
          <span className="field-label"><Mail size={15} aria-hidden="true" />Correo electrónico</span>
          <input
            id="auth-email"
            name="email"
            type="text"
            inputMode="email"
            autoComplete="email"
            value={values.email}
            aria-invalid={Boolean((touched.email || submitted) && fieldErrors.email)}
            aria-describedby="email-error"
            onChange={(event) => setValues((current) => ({ ...current, email: event.target.value }))}
            onBlur={() => setTouched((current) => ({ ...current, email: true }))}
          />
          {(touched.email || submitted) && fieldErrors.email && (
            <FieldError id="email-error">{fieldErrors.email}</FieldError>
          )}
        </label>
        <label htmlFor="auth-password">
          <span className="field-label"><LockKeyhole size={15} aria-hidden="true" />Contraseña</span>
          <input
            id="auth-password"
            name="password"
            type="password"
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            value={values.password}
            aria-invalid={Boolean((touched.password || submitted) && fieldErrors.password)}
            aria-describedby="password-error"
            onChange={(event) => setValues((current) => ({ ...current, password: event.target.value }))}
            onBlur={() => setTouched((current) => ({ ...current, password: true }))}
          />
          {(touched.password || submitted) && fieldErrors.password && (
            <FieldError id="password-error">{fieldErrors.password}</FieldError>
          )}
        </label>
        <button className="button primary full-width" type="submit" disabled={busy || hasErrors}>
          {busy ? <><LoaderCircle className="spin" size={17} />Procesando…</> : isRegister ? 'Crear cuenta' : 'Iniciar sesión'}
        </button>
      </form>
      <p className="auth-switch">
        {isRegister ? '¿Ya tienes una cuenta?' : '¿Aún no tienes cuenta?'}{' '}
        <Link to={isRegister ? '/login' : '/register'}>
          {isRegister ? 'Inicia sesión' : 'Regístrate'}
        </Link>
      </p>
    </section>
  );
}

function ErrorMessage({ message }) {
  return <div className="alert error" role="alert"><AlertCircle size={17} aria-hidden="true" />{message}</div>;
}

function Loading({ children = 'Cargando…' }) {
  return <div className="state-box" role="status"><LoaderCircle className="spin" size={20} aria-hidden="true" />{children}</div>;
}

function FieldError({ id, children }) {
  return <span className="field-error" id={id} role="alert" aria-live="polite">
    <AlertCircle size={14} aria-hidden="true" />{children}
  </span>;
}

function PlanLimitTooltip({ plan }) {
  const limit = plan === 'premium' ? frontendConfig.rateLimitPremium : frontendConfig.rateLimitFree;
  const period = frontendConfig.rateLimitWindowSeconds === 60
    ? 'por minuto'
    : `cada ${frontendConfig.rateLimitWindowSeconds} s`;
  const tooltip = `Límite: ${limit} enlaces ${period}.`;
  return (
    <span className="plan-tooltip">
      <button className="icon-button plan-info" type="button" aria-label={tooltip} title={tooltip} data-tooltip={tooltip}>
        <Info size={15} aria-hidden="true" />
      </button>
    </span>
  );
}

function ExpiryLabel({ expiresAt, now }) {
  if (!expiresAt) return <span className="expiry-state permanent"><CheckCircle2 size={14} />Sin expiración</span>;
  const date = new Date(expiresAt);
  const remainingMs = date.getTime() - now;
  if (remainingMs <= 0) return (
    <span className="expiry-state expired"><AlertCircle size={14} />Expirado · {date.toLocaleString()}</span>
  );

  const remaining = remainingMs >= 24 * 60 * 60 * 1000
    ? `${Math.floor(remainingMs / (24 * 60 * 60 * 1000))} días`
    : remainingMs >= 60 * 60 * 1000
      ? `${Math.floor(remainingMs / (60 * 60 * 1000))} horas`
      : remainingMs >= 60 * 1000
        ? `${Math.floor(remainingMs / (60 * 1000))} minutos`
        : 'menos de 1 minuto';
  return (
    <span className="expiry-state upcoming">
      <Clock3 size={14} />{date.toLocaleString()}<small>vence en {remaining}</small>
    </span>
  );
}

function Dashboard() {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [createValues, setCreateValues] = useState({ url: '', campaign: '', ttl: '' });
  const [ttlUnit, setTtlUnit] = useState('days');
  const [noExpiry, setNoExpiry] = useState(false);
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [links, setLinks] = useState([]);
  const [offset, setOffset] = useState(0);
  const [loadingUser, setLoadingUser] = useState(true);
  const [loadingLinks, setLoadingLinks] = useState(true);
  const [pageError, setPageError] = useState('');
  const [createError, setCreateError] = useState('');
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copyMessage, setCopyMessage] = useState('');
  const [confirmDelete, setConfirmDelete] = useState('');
  const [expiryNow, setExpiryNow] = useState(Date.now());
  const plan = user?.plan ?? 'free';
  const createErrors = {
    url: validateUrl(createValues.url),
    campaign: validateCampaign(createValues.campaign),
    ttl: noExpiry && plan === 'premium' ? '' : validateTtl(createValues.ttl, ttlUnit, plan),
  };
  const hasCreateErrors = Object.values(createErrors).some(Boolean);
  const previewTtl = noExpiry && plan === 'premium'
    ? null
    : createValues.ttl === ''
      ? (plan === 'free' ? frontendConfig.defaultTtlSeconds : null)
      : createErrors.ttl ? null : ttlSeconds(createValues.ttl, ttlUnit);

  useEffect(() => {
    const timer = window.setInterval(() => setExpiryNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const loadLinks = useCallback(async (nextOffset) => {
    setLoadingLinks(true);
    setPageError('');
    try {
      const result = await api.listLinks({ limit: PAGE_LIMIT, offset: nextOffset });
      setLinks(result.links);
      setOffset(nextOffset);
    } catch (error) {
      setPageError(error.message);
    } finally {
      setLoadingLinks(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.me()
      .then((result) => {
        if (active) setUser(result);
      })
      .catch((error) => {
        if (active) setPageError(error.message);
      })
      .finally(() => {
        if (active) setLoadingUser(false);
      });
    loadLinks(0);
    return () => { active = false; };
  }, []);

  async function handleCreate(event) {
    event.preventDefault();
    setSubmitted(true);
    if (hasCreateErrors) return;
    setCreateError('');
    setCreated(null);
    setBusy(true);
    const url = normalizeUrl(createValues.url);
    const campaign = normalizeCampaign(createValues.campaign);

    try {
      const data = { url };
      if (campaign) data.campaign = campaign;
      if (createValues.ttl && !(noExpiry && plan === 'premium')) {
        data.ttlSeconds = ttlSeconds(createValues.ttl, ttlUnit);
      }
      const result = await api.createLink(data);
      setCreated(result);
      setCreateValues({ url: '', campaign: '', ttl: '' });
      setTouched({});
      setSubmitted(false);
      setNoExpiry(false);
      setTtlUnit('days');
      await loadLinks(0);
    } catch (error) {
      setCreateError(error.message || 'No se pudo crear el enlace.');
    } finally {
      setBusy(false);
    }
  }

  async function copyUrl(url) {
    try {
      await navigator.clipboard.writeText(url);
      setCopyMessage('Enlace copiado.');
    } catch {
      setCopyMessage('No se pudo copiar. Comprueba los permisos del navegador.');
    }
  }

  async function toggleLink(link) {
    setPageError('');
    try {
      const updated = await api.updateLink(link.code, !link.active);
      setLinks((current) => current.map((item) => item.code === link.code ? updated : item));
    } catch (error) {
      setPageError(error.message);
    }
  }

  async function deleteLink(code) {
    setPageError('');
    try {
      await api.deleteLink(code);
      setConfirmDelete('');
      await loadLinks(offset);
    } catch (error) {
      setPageError(error.message);
    }
  }

  function logout() {
    clearToken();
    navigate('/login', { replace: true });
  }

  function shortUrl(code) {
    return `${gatewayUrl}/${encodeURIComponent(code)}`;
  }

  return (
    <>
      <header className="page-heading dashboard-heading">
        <div>
          <div className="eyebrow">PANEL DE CONTROL</div>
          <h1>Mis enlaces</h1>
        </div>
        <div className="user-summary">
          {loadingUser ? <span className="muted">Cargando perfil…</span> : user && (
            <>
              <span className="user-email">{user.email}</span>
              <span className="plan-summary">
                <span className={`plan-badge ${user.plan === 'premium' ? 'premium' : ''}`}>
                  {user.plan === 'premium' ? 'Premium' : 'Free'}
                </span>
                <PlanLimitTooltip plan={user.plan} />
              </span>
            </>
          )}
          <button className="button secondary" onClick={logout}><LogOut size={16} />Cerrar sesión</button>
        </div>
      </header>

      {pageError && <ErrorMessage message={pageError} />}
      {!loadingUser && !user && !pageError && <ErrorMessage message="No se pudo cargar tu perfil." />}

      <section className="card create-card">
        <div className="section-title">
          <div>
            <div className="eyebrow">NUEVO</div>
            <h2>Crear enlace</h2>
          </div>
          <span className="section-icon" aria-hidden="true"><Link2 size={20} /></span>
        </div>
        {createError && <ErrorMessage message={createError} />}
        <form className="create-form" noValidate onSubmit={handleCreate}>
          <label className="url-field" htmlFor="create-url">
            <span className="field-label"><Link2 size={15} aria-hidden="true" />URL larga</span>
            <input
              id="create-url"
              name="url"
              type="text"
              inputMode="url"
              placeholder="https://ejemplo.com/mi-campana"
              value={createValues.url}
              aria-invalid={Boolean((touched.url || submitted) && createErrors.url)}
              aria-describedby="url-error"
              onChange={(event) => setCreateValues((current) => ({ ...current, url: event.target.value }))}
              onBlur={() => setTouched((current) => ({ ...current, url: true }))}
            />
            {(touched.url || submitted) && createErrors.url && <FieldError id="url-error">{createErrors.url}</FieldError>}
          </label>
          <label htmlFor="create-campaign">
            <span className="field-label"><Tag size={15} aria-hidden="true" />Campaña <span className="optional">(opcional)</span></span>
            <input
              id="create-campaign"
              name="campaign"
              placeholder="Campaña de verano"
              value={createValues.campaign}
              aria-invalid={Boolean((touched.campaign || submitted) && createErrors.campaign)}
              aria-describedby="campaign-error"
              onChange={(event) => setCreateValues((current) => ({ ...current, campaign: event.target.value }))}
              onBlur={() => setTouched((current) => ({ ...current, campaign: true }))}
            />
            {(touched.campaign || submitted) && createErrors.campaign && (
              <FieldError id="campaign-error">{createErrors.campaign}</FieldError>
            )}
          </label>
          <div className="ttl-field">
            <label htmlFor="create-ttl">
              <span className="field-label"><Clock3 size={15} aria-hidden="true" />Tiempo de vida (TTL)</span>
              <span className="ttl-input-row">
                <input
                  id="create-ttl"
                  name="ttl"
                  type="number"
                  min="1"
                  step="1"
                  placeholder="Predeterminado"
                  value={createValues.ttl}
                  disabled={noExpiry && plan === 'premium'}
                  aria-invalid={Boolean((touched.ttl || submitted) && createErrors.ttl)}
                  aria-describedby="ttl-error"
                  onChange={(event) => setCreateValues((current) => ({ ...current, ttl: event.target.value }))}
                  onBlur={() => setTouched((current) => ({ ...current, ttl: true }))}
                />
                <select
                  value={ttlUnit}
                  aria-label="Unidad del TTL"
                  disabled={noExpiry && plan === 'premium'}
                  onChange={(event) => setTtlUnit(event.target.value)}
                  onBlur={() => setTouched((current) => ({ ...current, ttl: true }))}
                >
                  <option value="minutes">minutos</option>
                  <option value="hours">horas</option>
                  <option value="days">días</option>
                  <option value="weeks">semanas</option>
                  <option value="months">meses (30 días)</option>
                </select>
              </span>
              {(touched.ttl || submitted) && createErrors.ttl && <FieldError id="ttl-error">{createErrors.ttl}</FieldError>}
            </label>
            {plan === 'premium' && (
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={noExpiry}
                  onChange={(event) => setNoExpiry(event.target.checked)}
                />
                Sin expiración (premium)
              </label>
            )}
            <p className="ttl-default">
              {plan === 'free'
                ? `Vacío: ${formatDuration(frontendConfig.defaultTtlSeconds)}`
                : 'Vacío: sin expiración'}
            </p>
            {createErrors.ttl ? (
              null
            ) : previewTtl === null ? (
              <p className="ttl-preview" aria-live="polite">Sin expiración</p>
            ) : (
              <p className="ttl-preview" aria-live="polite">
                Expira el {durationFromNow(previewTtl).date}
              </p>
            )}
          </div>
          <button className="button primary create-button" type="submit" disabled={busy || hasCreateErrors || loadingUser || !user}>
            {busy ? <><LoaderCircle className="spin" size={17} />Creando…</> : <><Plus size={17} />Crear enlace</>}
          </button>
        </form>
        {created && (
          <div className="created-link">
            <div>
              <span className="field-hint"><CheckCircle2 size={14} />Tu nuevo enlace</span>
              <a href={created.shortUrl} target="_blank" rel="noreferrer">{created.shortUrl}</a>
            </div>
            <button className="button secondary" onClick={() => copyUrl(created.shortUrl)}><Copy size={15} />Copiar</button>
          </div>
        )}
      </section>

      <section className="card links-card">
        <div className="section-title">
          <div>
            <div className="eyebrow">GESTIÓN</div>
            <h2>Enlaces guardados</h2>
          </div>
          <span className="muted">Página {Math.floor(offset / PAGE_LIMIT) + 1}</span>
        </div>
        {copyMessage && <p className="inline-status" role="status">{copyMessage}</p>}
        {loadingLinks ? <Loading /> : links.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon"><Link2 size={20} aria-hidden="true" /></div>
            <h3>Aún no hay enlaces en esta página</h3>
            <p className="muted">{offset > 0 ? 'Vuelve a una página anterior.' : 'Crea tu primer enlace para comenzar.'}</p>
          </div>
        ) : (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>URL larga</th>
                    <th>Campaña</th>
                    <th>Estado</th>
                    <th>Expira</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {links.map((link) => {
                    const expired = link.expiresAt && new Date(link.expiresAt).getTime() <= expiryNow;
                    const status = expired ? 'expired' : link.active ? 'active' : 'inactive';
                    return (
                      <tr key={link.code}>
                        <td><code>{link.code}</code></td>
                        <td className="long-url" title={link.longUrl}>{link.longUrl}</td>
                        <td>{link.campaign || <span className="muted">—</span>}</td>
                        <td>
                          <span className={`status-badge ${status}`}>
                            {expired ? <AlertCircle size={14} /> : link.active ? <CheckCircle2 size={14} /> : <Pause size={14} />}
                            {expired ? 'Expirado' : link.active ? 'Activo' : 'Inactivo'}
                          </span>
                        </td>
                        <td><ExpiryLabel expiresAt={link.expiresAt} now={expiryNow} /></td>
                        <td>
                          <div className="table-actions">
                            <a className="text-button action-link" href={shortUrl(link.code)} target="_blank" rel="noreferrer">
                              <ExternalLink size={14} />Abrir
                            </a>
                            <button className="text-button action-link" onClick={() => copyUrl(shortUrl(link.code))}>
                              <Copy size={14} />Copiar
                            </button>
                            <Link className="text-button action-link" to={`/links/${encodeURIComponent(link.code)}`}>
                              <BarChart3 size={14} />Estadísticas
                            </Link>
                            <button
                              className="text-button action-link"
                              onClick={() => toggleLink(link)}
                              disabled={Boolean(expired && !link.active)}
                              title={expired && !link.active ? 'No se puede reactivar un enlace expirado' : undefined}
                            >
                              {link.active ? <ToggleRight size={15} /> : <ToggleLeft size={15} />}
                              {link.active ? 'Desactivar' : 'Activar'}
                            </button>
                            {confirmDelete === link.code ? (
                              <span className="delete-confirm">
                                ¿Eliminar?
                                <button className="text-button danger-text action-link" onClick={() => deleteLink(link.code)}>
                                  <Trash2 size={14} />Sí
                                </button>
                                <button className="text-button action-link" onClick={() => setConfirmDelete('')}>
                                  <X size={14} />No
                                </button>
                              </span>
                            ) : (
                              <button className="text-button danger-text action-link" onClick={() => setConfirmDelete(link.code)}>
                                <Trash2 size={14} />Eliminar
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <button
                className="button secondary"
                aria-label="Ir a la página anterior"
                disabled={offset === 0 || loadingLinks}
                onClick={() => loadLinks(Math.max(0, offset - PAGE_LIMIT))}
              >
                <ArrowLeft size={15} />Anterior
              </button>
              <span className="muted">{links.length} enlace(s) en esta página</span>
              <button
                className="button secondary"
                aria-label="Ir a la página siguiente"
                disabled={links.length < PAGE_LIMIT || loadingLinks}
                onClick={() => loadLinks(offset + PAGE_LIMIT)}
              >
                Siguiente<ArrowRight size={15} />
              </button>
            </div>
          </>
        )}
      </section>
    </>
  );
}

function useElapsedSeconds(updatedAt) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return updatedAt ? Math.max(0, Math.floor((Date.now() - updatedAt) / 1000)) : null;
}

function StatsCharts({ data }) {
  const byDay = data.byDay.map((item) => ({
    ...item,
    label: new Date(`${item.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
  }));
  return (
    <div className="charts-grid">
      <ChartCard title="Clics por día" className="wide-chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={byDay} margin={{ top: 8, right: 12, left: -18, bottom: 4 }}>
            <CartesianGrid stroke="#d5d9d7" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#50595b' }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#50595b' }} />
            <Tooltip />
            <Bar dataKey="clicks" name="Clics" fill="#154e59" radius={[2, 2, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
      <BreakdownChart title="Por país" values={data.byCountry} />
      <BreakdownChart title="Por dispositivo" values={data.byDevice} />
    </div>
  );
}

function ChartCard({ title, children, className = '' }) {
  return (
    <section className={`card chart-card ${className}`}>
      <h3><BarChart3 size={16} aria-hidden="true" />{title}</h3>
      {children}
    </section>
  );
}

function BreakdownChart({ title, values }) {
  const entries = Object.entries(values).map(([name, clicks]) => ({ name, clicks }));
  return (
    <ChartCard title={title}>
      {entries.length === 0 ? <p className="chart-empty">Sin datos todavía.</p> : (
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={entries} dataKey="clicks" nameKey="name" cx="50%" cy="50%" outerRadius="72%" label>
              {entries.map((entry, index) => (
                <Cell key={entry.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip />
          </PieChart>
        </ResponsiveContainer>
      )}
    </ChartCard>
  );
}

function DaysField({ id, value, onChange }) {
  const [error, setError] = useState('');
  function updateDays(event) {
    const nextValue = Number(event.target.value);
    const validationError = validateDays(nextValue);
    setError(validationError);
    if (!validationError) onChange(nextValue);
  }

  return (
    <label htmlFor={id}>
      <span className="field-label"><Activity size={15} aria-hidden="true" />Periodo</span>
      <select
        id={id}
        value={value}
        aria-invalid={Boolean(error)}
        aria-describedby={`${id}-error`}
        onChange={updateDays}
        onBlur={() => setError(validateDays(value))}
      >
        {Array.from({ length: 90 }, (_, index) => index + 1).map((days) => (
          <option value={days} key={days}>{days} {days === 1 ? 'día' : 'días'}</option>
        ))}
      </select>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </label>
  );
}

function LinkStats() {
  const { code = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedDays = Number(searchParams.get('days'));
  const [days, setDays] = useState(validateDays(requestedDays) ? 7 : requestedDays);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const busyRef = useRef(false);
  const elapsed = useElapsedSeconds(updatedAt);

  const refresh = useCallback(async (showLoading = false) => {
    if (busyRef.current) return;
    busyRef.current = true;
    if (showLoading) setLoading(true);
    try {
      const result = await api.linkStats(code, days);
      setData(result);
      setUpdatedAt(Date.now());
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
      busyRef.current = false;
    }
  }, [code, days]);

  useEffect(() => {
    if (validateDays(days)) return;
    setSearchParams({ days: String(days) }, { replace: true });
    refresh(true);
  }, [days, refresh, setSearchParams]);

  useEffect(() => {
    if (paused) return undefined;
    const timer = window.setInterval(() => refresh(false), 5000);
    return () => window.clearInterval(timer);
  }, [paused, refresh]);

  return (
    <>
      <header className="page-heading">
        <div>
          <Link className="back-link" to="/dashboard"><ArrowLeft size={15} />Volver a mis enlaces</Link>
          <div className="eyebrow">ESTADÍSTICAS DEL ENLACE</div>
          <h1><code>{code}</code></h1>
        </div>
        <div className="stats-controls">
          <DaysField id="link-stats-days" value={days} onChange={setDays} />
          <button className="button secondary" onClick={() => setPaused((value) => !value)}>
            {paused ? <Play size={15} /> : <Pause size={15} />}{paused ? 'Reanudar' : 'Pausar'}
          </button>
        </div>
      </header>
      <div className="refresh-status" role="status">
        <span className={`live-dot ${paused ? 'paused' : ''}`} />
        {paused ? 'Actualización pausada' : updatedAt ? `Actualizado hace ${elapsed} s` : 'Actualizando…'}
      </div>
      {error && <ErrorMessage message={error} />}
      {loading && !data ? <Loading>Cargando estadísticas…</Loading> : data && (
        <>
          <section className="card total-card">
            <div>
              <div className="eyebrow">CLICS ACUMULADOS</div>
              <div className="total-value">{data.total.toLocaleString()}</div>
            </div>
            <span className="total-icon" aria-hidden="true"><Activity size={22} /></span>
          </section>
          <StatsCharts data={data} />
        </>
      )}
      {!loading && !data && !error && <div className="empty-state card">No hay estadísticas disponibles.</div>}
    </>
  );
}

function Campaigns() {
  const [campaigns, setCampaigns] = useState([]);
  const [selected, setSelected] = useState('');
  const [days, setDays] = useState(7);
  const [report, setReport] = useState(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api.campaigns()
      .then((result) => {
        if (!active) return;
        setCampaigns(result.campaigns);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoadingList(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selected) {
      setReport(null);
      return undefined;
    }
    let active = true;
    setReport(null);
    setLoadingReport(true);
    setError('');
    api.campaignReport(selected, days)
      .then((result) => {
        if (active) setReport(result);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoadingReport(false);
      });
    return () => { active = false; };
  }, [selected, days]);

  return (
    <>
      <header className="page-heading">
        <div>
          <div className="eyebrow">INFORMES</div>
          <h1>Campañas</h1>
          <p className="muted">Consulta el rendimiento agregado de tus campañas.</p>
        </div>
        {selected && <DaysField id="campaign-stats-days" value={days} onChange={setDays} />}
      </header>
      {error && <ErrorMessage message={error} />}
      {loadingList ? <Loading>Cargando campañas…</Loading> : campaigns.length === 0 ? (
        <div className="empty-state card">
          <div className="empty-icon"><BarChart3 size={20} aria-hidden="true" /></div>
          <h3>No tienes campañas todavía</h3>
          <p className="muted">Añade una campaña al crear un enlace para ver sus informes.</p>
        </div>
      ) : (
        <section className="campaign-layout">
          <div className="card campaign-list">
            <h2>Tus campañas</h2>
            {campaigns.map((campaign) => (
              <button
                className={`campaign-item ${selected === campaign.campaign ? 'selected' : ''}`}
                key={campaign.campaign}
                onClick={() => setSelected(campaign.campaign)}
              >
                <span>
                  <strong>{campaign.campaign}</strong>
                  <small><Link2 size={12} />{campaign.links} enlace(s)</small>
                </span>
                <span className="campaign-total"><Activity size={13} />{campaign.total.toLocaleString()} clics</span>
              </button>
            ))}
          </div>
          <div className="campaign-detail">
            {!selected ? (
              <div className="empty-state card">Selecciona una campaña para ver el detalle.</div>
            ) : loadingReport ? <Loading>Cargando informe…</Loading> : report && (
              <>
                <section className="card total-card">
                  <div>
                    <div className="eyebrow">{report.campaign}</div>
                    <div className="total-value">{report.total.toLocaleString()} <span>clics</span></div>
                  </div>
                  <span className="total-icon" aria-hidden="true"><Clock3 size={22} /></span>
                </section>
                <StatsCharts data={report} />
                <section className="card top-links">
                  <h2>Enlaces destacados</h2>
                  {report.topLinks.length === 0 ? <p className="muted">Sin clics registrados todavía.</p> : (
                    <ol>
                      {report.topLinks.map((link) => (
                        <li key={link.code}>
                          <Link to={`/links/${encodeURIComponent(link.code)}`}>{link.code}</Link>
                          <span>{link.clicks.toLocaleString()} clics</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              </>
            )}
          </div>
        </section>
      )}
    </>
  );
}

export function App() {
  return (
    <HashRouter>
      <AppLayout>
        <Routes>
          <Route path="/login" element={<AuthPage key="login" mode="login" />} />
          <Route path="/register" element={<AuthPage key="register" mode="register" />} />
          <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
          <Route path="/links/:code" element={<ProtectedRoute><LinkStats /></ProtectedRoute>} />
          <Route path="/campaigns" element={<ProtectedRoute><Campaigns /></ProtectedRoute>} />
          <Route path="*" element={<Navigate to={getToken() ? '/dashboard' : '/login'} replace />} />
        </Routes>
      </AppLayout>
    </HashRouter>
  );
}
