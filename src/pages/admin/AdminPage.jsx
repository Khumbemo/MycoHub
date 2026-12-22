import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Users,
  Flag,
  ScrollText,
  LayoutGrid,
  Loader2,
  Search,
  Ban,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ROLE_ORDER } from '../../utils/roles';
import {
  ROLE_INFO,
  changeRole,
  clearFlag,
  deleteRecord,
  displayNameOf,
  loadOverview,
  setSuspended,
  watchAdminLog,
  watchFlagged,
  watchUsers,
} from '../../utils/admin';
import { cn } from '../../utils/cn';

const card = 'bg-white border border-gray-200 rounded-2xl p-5';
const btn =
  'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[11px] uppercase disabled:opacity-50 transition-colors';
const primary = `${btn} bg-emerald-700 hover:bg-emerald-800 text-white`;
const secondary = `${btn} bg-white border border-gray-300 hover:border-emerald-600 text-ink`;
const danger = `${btn} bg-rose-700 hover:bg-rose-800 text-white`;
const fmtDate = (d) => (d ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const fmtTime = (d) => (d ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');

const errorText = (e) =>
  e?.code === 'permission-denied'
    ? 'The server refused this. Your role may have changed, or the security rules are not deployed yet.'
    : (e?.message ?? 'Something went wrong.');

const ErrorNote = ({ error }) =>
  error ? (
    <p role="alert" className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
      {errorText(error)}
    </p>
  ) : null;

const useLive = (subscribe, deps) => {
  const [state, setState] = useState({ data: undefined, error: null });
  useEffect(() => {
    setState({ data: undefined, error: null });
    return subscribe(
      (data) => setState({ data, error: null }),
      (error) => setState({ data: [], error }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
};

const Spinner = () => (
  <div className="flex justify-center p-8">
    <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
  </div>
);

// ---------------------------------------------------------------------------

const Overview = ({ isAdmin }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    loadOverview().then(setData, setError);
  }, []);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Spinner />;
  const stat = (label, value, hint) => (
    <div key={label} className="rounded-xl bg-gray-50 border border-gray-200 p-3">
      <dt className="text-[10px] uppercase text-gray-600">{label}</dt>
      <dd className="text-2xl tabular-nums text-ink mt-1">{value}</dd>
      {hint && <dd className="text-[11.5px] text-gray-600 mt-0.5">{hint}</dd>}
    </div>
  );
  return (
    <div className="space-y-6">
      <section className={card} aria-labelledby="ov-people">
        <h3 id="ov-people" className="text-xs text-gray-500 uppercase mb-3">
          People
        </h3>
        <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {stat('Accounts', data.people)}
          {ROLE_ORDER.map((r) => stat(r.charAt(0) + r.slice(1).toLowerCase() + 's', data.byRole[r]))}
          {stat('Suspended', data.suspended)}
        </dl>
      </section>
      <section className={card} aria-labelledby="ov-records">
        <h3 id="ov-records" className="text-xs text-gray-500 uppercase mb-3">
          Records in the cloud
        </h3>
        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {stat('Records', data.records)}
          {stat('Research grade', data.research)}
          {stat('Flagged', data.flagged, data.flagged ? 'See Moderation' : 'Nothing to review')}
        </dl>
      </section>
      <section className={card} aria-labelledby="ov-roles">
        <h3 id="ov-roles" className="text-xs text-gray-500 uppercase mb-3">
          What each role can do
        </h3>
        <dl className="space-y-2 text-sm">
          {ROLE_ORDER.map((r) => (
            <div key={r} className="flex gap-3">
              <dt className="w-24 flex-shrink-0 text-[11px] uppercase text-ink pt-0.5">{r}</dt>
              <dd className="text-gray-700">{ROLE_INFO[r]}</dd>
            </div>
          ))}
        </dl>
        {!isAdmin && (
          <p className="text-[12px] text-gray-500 mt-3">Only admins can change roles or suspend accounts.</p>
        )}
      </section>
    </div>
  );
};

// ---------------------------------------------------------------------------

const PersonRow = ({ person, me, isAdmin }) => {
  const [role, setRole] = useState(person.role);
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(null); // 'role' | 'suspend'
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const self = person.id === me.id;

  useEffect(() => setRole(person.role), [person.role]);

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setConfirm(null);
      setReason('');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const name = displayNameOf(person);
  return (
    <li className="py-3" aria-label={name}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink truncate">
            {name}
            {self && <span className="ml-2 text-[10px] uppercase text-emerald-700">You</span>}
          </p>
          <p className="text-[11.5px] text-gray-600 truncate">
            {[person.email, `joined ${fmtDate(person.joinedAt)}`].filter(Boolean).join(' · ')}
          </p>
        </div>
        {person.suspended && (
          <span className="text-[10px] uppercase bg-rose-50 text-rose-700 border border-rose-200 rounded-lg px-2 py-1">
            Suspended
          </span>
        )}
        {isAdmin && !self ? (
          <div className="flex items-center gap-2">
            <label htmlFor={`role-${person.id}`} className="sr-only">
              Role for {name}
            </label>
            <select
              id={`role-${person.id}`}
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setConfirm(e.target.value === person.role ? null : 'role');
              }}
              disabled={busy}
              className="bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-2 text-sm text-ink"
            >
              {ROLE_ORDER.map((r) => (
                <option key={r} value={r}>
                  {r.charAt(0) + r.slice(1).toLowerCase()}
                </option>
              ))}
            </select>
            {person.suspended ? (
              <button
                type="button"
                className={secondary}
                disabled={busy}
                onClick={() => run(() => setSuspended(me, person, false))}
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Reinstate
              </button>
            ) : (
              <button
                type="button"
                className={secondary}
                disabled={busy}
                onClick={() => setConfirm(confirm === 'suspend' ? null : 'suspend')}
              >
                <Ban className="w-3.5 h-3.5" aria-hidden="true" /> Suspend
              </button>
            )}
          </div>
        ) : (
          <span className="text-[11px] uppercase text-gray-700 border border-gray-200 rounded-lg px-2 py-1">
            {person.role}
          </span>
        )}
      </div>

      {person.suspended && person.suspendedReason && (
        <p className="text-[12px] text-gray-600 mt-1">Reason: {person.suspendedReason}</p>
      )}

      {confirm === 'role' && (
        <div
          className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm flex flex-wrap items-center gap-2"
          role="group"
          aria-label={`Confirm role change for ${name}`}
        >
          <span className="flex-1 min-w-[12rem] text-amber-900">
            Make {name} {role === 'ADMIN' ? 'an' : 'a'} {role.toLowerCase()}? {ROLE_INFO[role]}
          </span>
          <button
            type="button"
            className={primary}
            disabled={busy}
            onClick={() => run(() => changeRole(me, person, role))}
          >
            Confirm
          </button>
          <button
            type="button"
            className={secondary}
            disabled={busy}
            onClick={() => {
              setRole(person.role);
              setConfirm(null);
            }}
          >
            Cancel
          </button>
        </div>
      )}

      {confirm === 'suspend' && (
        <div
          className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm space-y-2"
          role="group"
          aria-label={`Suspend ${name}`}
        >
          <p className="text-rose-900">
            {name} will still be able to read, but not add or change records or identifications. Their role's powers
            stop until you reinstate them.
          </p>
          <label htmlFor={`reason-${person.id}`} className="block text-[10px] uppercase text-gray-700">
            Reason (recorded in the audit log)
          </label>
          <input
            id={`reason-${person.id}`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            className="w-full bg-white border border-gray-300 rounded-xl px-3 py-2 text-sm text-ink"
            placeholder="e.g. repeated spam records"
          />
          <div className="flex gap-2">
            <button
              type="button"
              className={danger}
              disabled={busy}
              onClick={() => run(() => setSuspended(me, person, true, reason))}
            >
              Suspend
            </button>
            <button type="button" className={secondary} disabled={busy} onClick={() => setConfirm(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {error && (
        <div className="mt-2">
          <ErrorNote error={error} />
        </div>
      )}
    </li>
  );
};

const People = ({ me, isAdmin }) => {
  const { data, error } = useLive(watchUsers, []);
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data ?? []).filter(
      (u) =>
        (roleFilter === 'ALL' || (roleFilter === 'SUSPENDED' ? u.suspended : u.role === roleFilter)) &&
        (!needle || `${u.displayName ?? ''} ${u.email ?? ''} ${u.id}`.toLowerCase().includes(needle)),
    );
  }, [data, q, roleFilter]);

  return (
    <section className={card} aria-labelledby="people-h">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
        <h3 id="people-h" className="text-xs text-gray-500 uppercase">
          People {data && <span className="tabular-nums">({data.length})</span>}
        </h3>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <label htmlFor="people-search" className="sr-only">
              Search people
            </label>
            <input
              id="people-search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name or email"
              className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-3 py-2 text-sm text-ink"
            />
          </div>
          <label htmlFor="people-filter" className="sr-only">
            Filter by role
          </label>
          <select
            id="people-filter"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-2 text-sm text-ink"
          >
            <option value="ALL">Everyone</option>
            {ROLE_ORDER.map((r) => (
              <option key={r} value={r}>
                {r.charAt(0) + r.slice(1).toLowerCase()}s
              </option>
            ))}
            <option value="SUSPENDED">Suspended</option>
          </select>
        </div>
      </div>
      <ErrorNote error={error} />
      {data === undefined ? (
        <Spinner />
      ) : list.length === 0 ? (
        <p className="text-sm text-gray-600">No one matches.</p>
      ) : (
        <ul className="divide-y divide-gray-100" aria-label="People">
          {list.map((u) => (
            <PersonRow key={u.id} person={u} me={me} isAdmin={isAdmin} />
          ))}
        </ul>
      )}
      {isAdmin && (
        <p className="text-[12px] text-gray-500 mt-3">
          Changes apply at once on the person's device. You can't change your own role or suspend yourself; ask another
          admin.
        </p>
      )}
    </section>
  );
};

// ---------------------------------------------------------------------------

const FlaggedRow = ({ r }) => {
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState(null);
  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <li className="py-3" aria-label={`${r.scientificName} ${r.collectionNumber}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-ink">
            <span className="italic">{r.scientificName}</span>
            <span className="text-gray-600"> · {r.collectionNumber}</span>
          </p>
          <p className="text-[11.5px] text-gray-600">
            {[r.collectorName, r.locality, r.timestamp?.slice(0, 10)].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={secondary} disabled={busy} onClick={() => run(() => clearFlag(r.remoteId))}>
            Clear flag
          </button>
          {confirmDelete ? (
            <>
              <button
                type="button"
                className={danger}
                disabled={busy}
                onClick={() => run(() => deleteRecord(r.remoteId))}
              >
                Delete record
              </button>
              <button type="button" className={secondary} disabled={busy} onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" className={secondary} disabled={busy} onClick={() => setConfirmDelete(true)}>
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Delete
            </button>
          )}
        </div>
      </div>
      {error && (
        <div className="mt-2">
          <ErrorNote error={error} />
        </div>
      )}
    </li>
  );
};

const Moderation = () => {
  const { data, error } = useLive(watchFlagged, []);
  return (
    <section className={card} aria-labelledby="mod-h">
      <h3 id="mod-h" className="text-xs text-gray-500 uppercase mb-1">
        Flagged records {data && <span className="tabular-nums">({data.length})</span>}
      </h3>
      <p className="text-[12px] text-gray-600 mb-3">
        Identifiers flag records that look wrong or unsafe. Clear the flag to put a record back into review, or delete
        it.
      </p>
      <ErrorNote error={error} />
      {data === undefined ? (
        <Spinner />
      ) : data.length === 0 ? (
        <p className="text-sm text-gray-600">No flagged records.</p>
      ) : (
        <ul className="divide-y divide-gray-100" aria-label="Flagged records">
          {data.map((r) => (
            <FlaggedRow key={r.remoteId} r={r} />
          ))}
        </ul>
      )}
    </section>
  );
};

// ---------------------------------------------------------------------------

const ACTION_TEXT = { role: 'Role change', suspend: 'Suspended', unsuspend: 'Reinstated' };

const AuditLog = () => {
  const { data, error } = useLive(watchAdminLog, []);
  return (
    <section className={card} aria-labelledby="log-h">
      <h3 id="log-h" className="text-xs text-gray-500 uppercase mb-1">
        Audit log
      </h3>
      <p className="text-[12px] text-gray-600 mb-3">
        Every role change and suspension, newest first. Entries can't be edited or deleted.
      </p>
      <ErrorNote error={error} />
      {data === undefined ? (
        <Spinner />
      ) : data.length === 0 ? (
        <p className="text-sm text-gray-600">No admin changes yet.</p>
      ) : (
        <div className="overflow-x-auto -mx-2 px-2">
          <table className="w-full text-sm min-w-[560px]">
            <thead>
              <tr className="text-left text-[10px] uppercase text-gray-600">
                <th className="py-2 pr-3 font-semibold">When</th>
                <th className="py-2 pr-3 font-semibold">Admin</th>
                <th className="py-2 pr-3 font-semibold">Change</th>
                <th className="py-2 pr-3 font-semibold">Person</th>
                <th className="py-2 font-semibold">Detail</th>
              </tr>
            </thead>
            <tbody>
              {data.map((e) => (
                <tr key={e.id} className="border-t border-gray-100 align-top">
                  <td className="py-2 pr-3 whitespace-nowrap tabular-nums">{fmtTime(e.at)}</td>
                  <td className="py-2 pr-3">{e.actorName}</td>
                  <td className="py-2 pr-3">{ACTION_TEXT[e.action] ?? e.action}</td>
                  <td className="py-2 pr-3">{e.targetName}</td>
                  <td className="py-2">
                    {e.before} → {e.after}
                    {e.reason && <span className="block text-[11.5px] text-gray-600">Reason: {e.reason}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

// ---------------------------------------------------------------------------

const AdminPage = () => {
  const { user, isOffline, hasRole } = useAuth();
  const isAdmin = hasRole('ADMIN');
  const tabs = [
    ['overview', 'Overview', LayoutGrid],
    ['people', 'People', Users],
    ['moderation', 'Moderation', Flag],
    ...(isAdmin ? [['log', 'Audit log', ScrollText]] : []),
  ];
  const [tab, setTab] = useState('overview');

  if (isOffline || !hasRole('CURATOR')) {
    return (
      <div className={cn(card, 'max-w-lg mx-auto mt-6 text-center')}>
        <ShieldCheck className="w-8 h-8 mx-auto text-emerald-700 mb-3" aria-hidden="true" />
        <h2 className="text-xl text-ink mb-2">Admin</h2>
        <p className="text-sm text-gray-600">
          {isOffline
            ? 'Admin controls need a signed-in account and a connection.'
            : user?.suspended
              ? 'Your account is suspended, so admin controls are unavailable.'
              : 'Admin controls are for curators and admins. Ask an admin if you need access.'}
        </p>
        <Link to="/" className={cn(secondary, 'mt-4')}>
          Back to dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="pb-12 pt-4 max-w-5xl mx-auto space-y-6">
      <header className="px-2">
        <h2 className="text-3xl text-ink leading-none">Admin</h2>
        <p className="text-[10px] text-gray-500 uppercase mt-2">
          Signed in as {displayNameOf(user)} · {user.role.toLowerCase()}
        </p>
      </header>

      <div role="tablist" aria-label="Admin sections" className="flex flex-wrap gap-2 px-1">
        {tabs.map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            onClick={() => setTab(id)}
            className={cn(
              btn,
              tab === id
                ? 'bg-emerald-700 text-white'
                : 'bg-white border border-gray-200 text-gray-700 hover:border-emerald-600',
            )}
          >
            <Icon className="w-3.5 h-3.5" aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'overview' && <Overview isAdmin={isAdmin} />}
        {tab === 'people' && <People me={user} isAdmin={isAdmin} />}
        {tab === 'moderation' && <Moderation />}
        {tab === 'log' && isAdmin && <AuditLog />}
      </div>
    </div>
  );
};

export default AdminPage;
