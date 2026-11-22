import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useDocumentTitle } from '../../lib/hooks.js';
import { Logo } from '../../components/ui.jsx';

/**
 * Terms of use and privacy notice for the pilot. Plain language, written for India's Digital
 * Personal Data Protection Act 2023. Keep LEGAL_VERSION in server/src/services/legal.js in
 * step with this wording: people are asked to accept again when it changes.
 */
export const LEGAL_VERSION = '2026-11-pilot-1';
const UPDATED = '22 November 2026';
const CONTACT = import.meta.env.VITE_SUPPORT_EMAIL || '';

function Contact() {
  return CONTACT ? (
    <a href={`mailto:${CONTACT}`}>{CONTACT}</a>
  ) : (
    <>the CareCall team, through the operations desk or your care manager</>
  );
}

function LegalLayout({ title, children }) {
  return (
    <div className="legal">
      <header className="legal-head">
        <Link to="/" aria-label="CareCall home">
          <Logo />
        </Link>
      </header>
      <main className="legal-body">
        <Link to="/" className="btn ghost sm" style={{ paddingLeft: 4 }}>
          <ArrowLeft size={18} /> Back
        </Link>
        <h1>{title}</h1>
        <p className="muted small">
          Pilot version {LEGAL_VERSION} · last updated {UPDATED}
        </p>
        {children}
        <p className="small muted" style={{ marginTop: 32 }}>
          See also: <Link to="/terms">Terms of use</Link> · <Link to="/privacy">Privacy notice</Link>
        </p>
      </main>
    </div>
  );
}

export function Privacy() {
  useDocumentTitle('Privacy notice');
  return (
    <LegalLayout title="Privacy notice">
      <p>
        CareCall arranges doorstep healthcare and elder care. To do that we need some of your personal and health information. This notice explains what we collect, why, who
        sees it and what you can do about it. It is written for India’s Digital Personal Data Protection Act, 2023.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Account details:</strong> name, email, phone number, city and home address (and its map location, so the nearest professional can be sent).
        </li>
        <li>
          <strong>Health information you or your care team add:</strong> conditions, allergies, medicines and whether doses were taken, vital-sign readings, visit reports,
          prescriptions, uploaded reports, messages to the health assistant, and alerts such as SOS or falls.
        </li>
        <li>
          <strong>Voice check-ins:</strong> only measurements such as speaking speed and pauses. The recording itself is not stored.
        </li>
        <li>
          <strong>Room monitor:</strong> the camera picture is analysed on that device and never uploaded or recorded. Only a “fall detected” event is sent.
        </li>
        <li>
          <strong>Live location</strong> of a professional during a visit, and of a patient when they press SOS.
        </li>
        <li>
          <strong>Payments:</strong> amount, method and status. Card and UPI details are handled by the payment provider, not stored by CareCall.
        </li>
      </ul>

      <h2>Why we use it</h2>
      <ul>
        <li>To book visits, send the right professional, and keep a medical record they can read.</li>
        <li>To remind you about medicines and appointments.</li>
        <li>To raise alerts to family, your care manager, the operations desk and, in an emergency, an ambulance.</li>
        <li>To measure and improve the pilot, using totals and averages that do not name anyone.</li>
      </ul>
      <p>We do not sell your information or use it for advertising.</p>

      <h2>Who can see it</h2>
      <ul>
        <li>You, and the family members you link with your family code. You can remove them at any time.</li>
        <li>Professionals assigned to your visits, and your care manager.</li>
        <li>The CareCall operations desk, to run the service and respond to emergencies.</li>
        <li>Partner labs, pharmacies and suppliers, only for the orders and tests they fulfil.</li>
        <li>An ambulance provider, when an emergency alert is dispatched.</li>
      </ul>
      <p>
        Service providers that run parts of CareCall for us (hosting, database, email, text messages, payments) process data only on our instructions. Data may be stored on
        servers outside India where a provider requires it, with the safeguards the law requires.
      </p>

      <h2>Your rights</h2>
      <ul>
        <li>
          <strong>See and download</strong> everything we hold about you: Profile → Privacy and your data → Download my data.
        </li>
        <li>
          <strong>Correct</strong> your details in Profile, or ask your care team to correct a record.
        </li>
        <li>
          <strong>Delete your account:</strong> Profile → Privacy and your data → Delete my account. Where a record is shared with someone else (for example a visit report a
          doctor wrote), your name and contact details are removed and the record is kept without them.
        </li>
        <li>
          <strong>Withdraw consent</strong> by deleting your account. We will then stop processing your information, except where the law requires us to keep it.
        </li>
        <li>
          <strong>Complain</strong> to <Contact />. If you are not satisfied, you can approach the Data Protection Board of India.
        </li>
      </ul>

      <h2>How long we keep it</h2>
      <p>
        For as long as your account is open, and afterwards only as long as the law requires for medical and payment records. During the pilot, test data may be deleted when
        the pilot ends. You will be told before that happens.
      </p>

      <h2>Security</h2>
      <p>
        Passwords are stored as one-way hashes, connections are encrypted, and every record is checked against who is allowed to see it. No system is perfectly secure. If we
        learn of a breach affecting you, we will tell you and the authorities as the law requires.
      </p>

      <h2>Children</h2>
      <p>CareCall accounts are for adults. A parent or guardian must manage care for anyone under 18.</p>

      <h2>Contact</h2>
      <p>
        Questions about your data: <Contact />.
      </p>
    </LegalLayout>
  );
}

export function Terms() {
  useDocumentTitle('Terms of use');
  return (
    <LegalLayout title="Terms of use">
      <div className="callout warn">
        <div>
          <strong>CareCall is not an emergency service.</strong> In a medical emergency call <a href="tel:112">112</a>, or <a href="tel:108">108</a> for an ambulance, first.
          The SOS button alerts your family and the CareCall desk, but help through CareCall can take longer than calling 108.
        </div>
      </div>

      <h2>The pilot</h2>
      <p>
        CareCall is in a pilot. Features may change, be paused or have problems, and the pilot may end. We will tell you before it ends and give you time to download your data.
      </p>

      <h2>What CareCall does</h2>
      <p>
        CareCall connects patients and families with independent, verified doctors, nurses, physiotherapists, caregivers, labs, pharmacies and ambulance providers, and gives
        you tools to manage care at home. The professional who treats you is responsible for the medical care they give.
      </p>

      <h2>The health assistant, alerts and monitoring are aids</h2>
      <ul>
        <li>The health assistant suggests how urgent a problem may be and which service may help. It is not a diagnosis. When in doubt, see a doctor.</li>
        <li>Medicine reminders, vital-sign alerts, voice check-ins and the room monitor can miss things or raise false alarms. They do not replace supervision.</li>
        <li>Alerts depend on phones, internet connections and third-party services being available.</li>
      </ul>

      <h2>Your responsibilities</h2>
      <ul>
        <li>Give accurate information, especially about health, allergies and medicines.</li>
        <li>Keep your password private. Tell us at once if you think someone else has used your account.</li>
        <li>Only link to and manage care for someone who has agreed to it, or whom you are legally allowed to act for.</li>
        <li>Treat professionals with respect. Abuse or unsafe behaviour ends access to the service.</li>
      </ul>

      <h2>Professionals</h2>
      <p>
        Professionals must hold a valid registration for their work, upload their documents for checking, and follow their professional code. CareCall may suspend anyone whose
        documents cannot be verified or who receives serious complaints.
      </p>

      <h2>Prices and payment</h2>
      <p>
        Prices are shown before you book. You can pay in person (cash or UPI) or online where available. Plan visits are covered as described on the plan. Cancel a visit in
        the app before the professional sets off.
      </p>

      <h2>Liability</h2>
      <p>
        CareCall is provided as it is during the pilot. To the extent the law allows, CareCall is not responsible for losses caused by service interruptions, by information
        you did not provide, or by the independent care decisions of professionals. Nothing here limits rights you have under consumer protection law.
      </p>

      <h2>Changes and contact</h2>
      <p>
        If these terms change, you will be asked to accept the new version in the app. Questions: <Contact />. These terms are governed by the laws of India.
      </p>
    </LegalLayout>
  );
}
