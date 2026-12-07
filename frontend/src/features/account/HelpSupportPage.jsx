import { useState } from 'react';
import { HelpCircle, Mail, Phone, Clock, Send, CheckCircle2, AlertCircle, BookOpen } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ROLES, ROLE_LABELS, normalizeRole } from '@/constants/roles';
import { apiClient } from '@/services/apiClient';
import { ENDPOINTS } from '@/services/endpoints';

const ROLE_FAQS = {
  [ROLES.ADMIN]: [
    { q: 'How do I invite or provision new portal users?', a: 'Go to User Management from the sidebar to create internal users (@oemportal.in) or send 72-hour Centre Sign-Up links.' },
    { q: 'How do I approve, reject, or blacklist a centre?', a: 'Open Centre Master, click View on any centre to review documents and bank proofs, and use Approve, Reject, or Eligibility Oversight.' },
  ],
  [ROLES.PM]: [
    { q: 'How do I assign an auditor from Centre Master?', a: 'Click the Assign Auditor icon on any centre row or open Centre Details and click Assign Auditor on the left of the Centre Name.' },
    { q: 'How do I track centre sign-up invitations?', a: 'Use Send Sign-Up Link and Sign-Up Invites & Follow-Up on the Centre Master page to monitor 72-hour invite statuses.' },
  ],
  [ROLES.OPERATIONS]: [
    { q: 'How do I follow up on pending centre registrations?', a: 'Open Sign-Up Invites & Follow-Up in Centre Master to log call/email follow-ups and resend expired 72-hour links.' },
    { q: 'How do I verify centre documents and bank details?', a: 'Open any centre profile via View, inspect Documents and Bank & Commercials tabs, and mark them Verified or Rejected.' },
  ],
  [ROLES.AUDITOR]: [
    { q: 'Where do I find my assigned centre audits?', a: 'Open Audit Assignments from the sidebar to view scheduled centres, technical scans, and mock readiness checklists.' },
    { q: 'How do I flag a centre section for rework?', a: 'Open the assigned audit checklist, flag the specific submodule/section with a mandatory rework reason, and submit findings.' },
  ],
  [ROLES.FINANCE]: [
    { q: 'How do I verify centre payment eligibility?', a: 'Only centres with Verified bank details (isPaymentEligible = true) are cleared for cost sheets, invoices, and settlements.' },
    { q: 'Where do I reconcile centre payouts?', a: 'Use Invoices & Billing and Payment Reconciliation in the Finance section to track advances and final payouts.' },
  ],
  [ROLES.CENTRE]: [
    { q: 'How do I complete my 6-step Centre Profile onboarding?', a: 'Open My Centre Profile, fill Basic Info, Personnel, Documents, Building & Labs, Power & Network, and Bank Details, then click Final Submit Application.' },
    { q: 'Why did my 72-hour sign-up link expire?', a: 'Sign-up links expire 72 hours after issuance for security. Contact Assessinfra Operations or request a renewed link from your Project Manager.' },
  ],
};

export default function HelpSupportPage() {
  const { user } = useAuth();
  const roleKey = normalizeRole(user?.role);
  const roleLabel = ROLE_LABELS[roleKey] || user?.role || 'Portal User';
  const faqs = ROLE_FAQS[roleKey] || ROLE_FAQS[ROLES.CENTRE];

  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('Technical Issue');
  const [priority, setPriority] = useState('Medium');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resultMsg, setResultMsg] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setResultMsg(null);
    if (subject.trim().length < 3 || message.trim().length < 10) {
      setResultMsg({ type: 'error', text: 'Please enter a valid subject and at least 10 characters describing your query.' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.post(ENDPOINTS.AUTH.SUPPORT_TICKET, {
        subject: subject.trim(),
        category,
        priority,
        message: message.trim(),
      });
      if (res?.success) {
        setResultMsg({
          type: 'success',
          text: `Support query submitted successfully (Ticket ID: ${res.data?.ticketId || 'LOGGED'}). Our team will respond shortly.`,
        });
        setSubject('');
        setMessage('');
        setPriority('Medium');
      }
    } catch (err) {
      setResultMsg({
        type: 'error',
        text: err?.data?.error?.message || err?.message || 'Unable to submit support query.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: 980, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header" style={{ marginBottom: 4 }}>
        <h1 className="page-header__title">Help &amp; Support</h1>
        <p className="page-header__subtitle">
          Assessinfra Technology Pvt. Ltd. — OECM Portal support desk and role-specific guidance for {roleLabel}.
        </p>
      </div>

      {/* Support Contact Banner */}
      <div className="card" style={{ padding: 20, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 8, background: '#eff6ff', color: '#1e40af', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Mail size={18} />
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', color: '#64748b' }}>Support Email</div>
            <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#0f172a' }}>support@assessinfra.in</div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 8, background: '#f0fdf4', color: '#16a34a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Phone size={18} />
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', color: '#64748b' }}>Operations Desk</div>
            <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#0f172a' }}>Assessinfra Technology Pvt. Ltd.</div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 8, background: '#fef3c7', color: '#b45309', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Clock size={18} />
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', color: '#64748b' }}>Support Hours</div>
            <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#0f172a' }}>Mon–Sat, 9:00 AM – 7:00 PM IST</div>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20 }}>
        {/* Role-Tailored FAQs */}
        <div className="card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BookOpen size={18} color="#1e40af" />
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
              Quick Guide ({roleLabel})
            </h3>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {faqs.map((item, idx) => (
              <div key={idx} style={{ padding: '12px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0f172a', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <HelpCircle size={14} color="#2563eb" /> {item.q}
                </div>
                <p style={{ margin: '6px 0 0', fontSize: '0.82rem', color: '#475569', lineHeight: 1.55 }}>
                  {item.a}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Submit Support Ticket */}
        <form className="card" onSubmit={handleSubmit} style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Send size={17} color="#1e40af" />
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Submit a Support Query</h3>
          </div>

          {resultMsg && (
            <div
              role="alert"
              style={{
                padding: '10px 14px',
                borderRadius: 6,
                background: resultMsg.type === 'error' ? '#fef2f2' : '#f0fdf4',
                border: `1px solid ${resultMsg.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
                color: resultMsg.type === 'error' ? '#991b1b' : '#166534',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: '0.82rem',
                fontWeight: 600,
              }}
            >
              {resultMsg.type === 'error' ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
              <span>{resultMsg.text}</span>
            </div>
          )}

          <div className="form-group">
            <label className="form-label" style={{ fontWeight: 600 }}>Subject *</label>
            <input
              type="text"
              className="form-control"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Brief summary of your issue or request"
              required
              minLength={3}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>Category</label>
              <select className="form-control" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="Technical Issue">Technical Issue</option>
                <option value="Centre Onboarding">Centre Onboarding</option>
                <option value="Audit & Verification">Audit &amp; Verification</option>
                <option value="Billing & Payouts">Billing &amp; Payouts</option>
                <option value="Account & Access">Account &amp; Access</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>Priority</label>
              <select className="form-control" value={priority} onChange={(e) => setPriority(e.target.value)}>
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
                <option value="Critical">Critical</option>
              </select>
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" style={{ fontWeight: 600 }}>Description *</label>
            <textarea
              className="form-control"
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Provide details, centre code, or steps to reproduce..."
              required
              minLength={10}
            />
          </div>

          <div style={{ marginTop: 'auto', display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary" disabled={submitting} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Send size={14} /> {submitting ? 'Submitting...' : 'Submit Query'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
