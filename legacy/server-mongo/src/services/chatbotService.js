import { Application } from '../models/Application.js';
import { Certificate } from '../models/Certificate.js';
import { Instrument } from '../models/Instrument.js';
import { ReminderLog } from '../models/ReminderLog.js';
import { User } from '../models/User.js';

const DOMAIN_KNOWLEDGE = [
  {
    keywords: ['mpe', 'maximum permissible error', 'tolerance', 'class iii', 'eccentric', 'repeatability', 'zero error'],
    answer:
      'Under the Legal Metrology (General) Rules, 2011 and OIML recommendations, officers test:\n' +
      '• Zero Error: Balance must return to zero within ±0.5e when unloaded.\n' +
      '• Repeatability: Repeated loadings of the same reference mass must stay within MPE.\n' +
      '• Eccentric Loading: Corner/off-center pan tests (at ~1/3 max capacity) must stay within MPE.\n' +
      '• Typical Class III MPE: ±0.5e (0–500e), ±1.0e (500–2000e), ±1.5e (>2000e). Fuel dispensers (Class 0.5) allow ±0.5% (±25 mL per 5 L).',
  },
  {
    keywords: ['hmac', 'qr', 'tamper', 'forge', 'forgery', 'signature', 'sha256', 'verify', 'key rotation', 'kid'],
    answer:
      'MetriVerify signs the canonical string `certNumber|serialNumber|expiryDate` using HMAC-SHA256 with a server-only secret key identified by `kid` (supporting zero-downtime key rotation). The base64url tag is embedded in an Error-Correction Level H QR code (survives ~30% surface damage). Scanning `/verify/{certNumber}?sig=...&kid=...` checks the signature in constant time (`timingSafeEqual`) and reads live status (`VALID`, `EXPIRING_SOON`, `EXPIRED`, `REVOKED`) from MongoDB.',
  },
  {
    keywords: ['workflow', 'state machine', 'process', 'step', 'lifecycle', 'how long', 'certificate issued'],
    answer:
      'The server enforces a strict 5-state verification workflow:\n' +
      '1. `submitted` — Merchant registers instrument (unique serial) and files an application.\n' +
      '2. `assigned` — Admin Directorate assigns a jurisdiction-matched LMO or accredited lab.\n' +
      '3. `inspected` — Officer/Lab submits measurements + mandatory timestamped photographs (1:1 inspection record).\n' +
      '4. `approved` or `rejected` — Admin reviews evidence; only an `approved` PASS inspection can issue a signed QR certificate.',
  },
  {
    keywords: ['expir', 'renew', 'reminder', 'cron', '30 day', '15 day'],
    answer:
      'A `node-cron` job sweeps certificates daily at midnight (`0 0 * * *`): certificates within 30 days of expiry become `EXPIRING_SOON`, and past-expiry ones become `EXPIRED`. Deduplicated renewal notices are queued at **30, 15, and 0 days** before expiry.',
  },
  {
    keywords: ['act', '2009', '2011', 'law', 'legal metrology', 'sih26036', 'oiml'],
    answer:
      'Under the Legal Metrology Act, 2009 and Legal Metrology (General) Rules, 2011, every weighing or measuring instrument used in commercial trade must be verified before initial use and re-verified at prescribed intervals by a Legal Metrology Officer (LMO) or approved test centre.',
  },
];

async function buildRoleScopedSummary(user) {
  if (!user) {
    return {
      role: 'public',
      suggestions: [
        'How does QR tamper detection work?',
        'What is Maximum Permissible Error (MPE)?',
        'Explain the verification lifecycle',
      ],
      contextText: 'Public unauthenticated visitor.',
    };
  }

  if (user.role === 'merchant') {
    const [instruments, apps, certs, reminders] = await Promise.all([
      Instrument.find({ ownerId: user.id }).lean(),
      Application.find({ applicantId: user.id }).populate('instrumentId', 'serialNumber model').lean(),
      Certificate.find({ ownerId: user.id }).populate('instrumentId', 'serialNumber model').lean(),
      ReminderLog.find({ ownerId: user.id }).sort({ sentAt: -1 }).limit(5).lean(),
    ]);

    const expiring = certs.filter((c) => ['EXPIRING_SOON', 'EXPIRED'].includes(c.status));
    const pendingApps = apps.filter((a) => ['submitted', 'assigned', 'inspected'].includes(a.status));
    const rejectedApps = apps.filter((a) => a.status === 'rejected');

    return {
      role: 'merchant',
      data: { instruments, apps, certs, reminders, expiring, pendingApps, rejectedApps },
      suggestions: [
        'Which of my certificates are expiring or expired?',
        'Summarize my active applications',
        'How do I apply for renewal?',
      ],
      contextText: `Merchant ${user.name}: ${instruments.length} instruments, ${pendingApps.length} active applications, ${certs.length} certificates (${expiring.length} expiring/expired).`,
    };
  }

  if (user.role === 'officer' || user.role === 'lab') {
    const assignedApps = await Application.find({ assignedOfficer: user.id })
      .populate('instrumentId', 'serialNumber manufacturer model location type')
      .lean();
    const pending = assignedApps.filter((a) => a.status === 'assigned');
    const completed = assignedApps.filter((a) => a.status !== 'assigned');

    return {
      role: user.role,
      data: { assignedApps, pending, completed },
      suggestions: [
        'Show my pending inspection queue',
        'What are the MPE & eccentric loading rules?',
        'What evidence is mandatory for submission?',
      ],
      contextText: `${user.role.toUpperCase()} ${user.name}: ${pending.length} pending inspections, ${completed.length} completed.`,
    };
  }

  // Admin
  const [totalInstruments, submittedApps, inspectedApps, certs, officers] = await Promise.all([
    Instrument.countDocuments(),
    Application.find({ status: 'submitted' }).populate('instrumentId', 'serialNumber').lean(),
    Application.find({ status: 'inspected' }).populate('instrumentId', 'serialNumber').lean(),
    Certificate.find().select('certNumber status expiryDate').lean(),
    User.find({ role: { $in: ['officer', 'lab'] } }).select('name role jurisdiction').lean(),
  ]);

  const expiredCount = certs.filter((c) => c.status === 'EXPIRED').length;
  const expiringCount = certs.filter((c) => c.status === 'EXPIRING_SOON').length;

  return {
    role: 'admin',
    data: { totalInstruments, submittedApps, inspectedApps, certs, officers, expiredCount, expiringCount },
    suggestions: [
      'Give me a directorate status summary',
      'Which applications need assignment or approval?',
      'How many certificates are expiring or expired?',
    ],
    contextText: `Admin Directorate: ${totalInstruments} instruments, ${submittedApps.length} awaiting assignment, ${inspectedApps.length} awaiting approval, ${expiringCount} expiring soon, ${expiredCount} expired.`,
  };
}

function generateDeterministicReply(message, scoped) {
  const q = message.toLowerCase();

  // Check role-specific live data queries first
  if (scoped.role === 'merchant' && scoped.data) {
    const { instruments, certs, expiring, pendingApps, rejectedApps, reminders } = scoped.data;

    if (q.includes('expir') || q.includes('renew') || q.includes('alert') || q.includes('reminder')) {
      if (expiring.length === 0) {
        return `All ${certs.length} of your issued certificates are currently in good standing (none expiring within 30 days or expired).`;
      }
      const lines = expiring.map(
        (c) =>
          `• **${c.certNumber}** (${c.instrumentId?.serialNumber || 'Device'}): status **${c.status}**, expiry ${new Date(c.expiryDate).toISOString().slice(0, 10)}`
      );
      return `You have **${expiring.length}** certificate(s) needing renewal attention:\n${lines.join('\n')}\n\nClick **Apply Renewal** next to the instrument in your Registered Instruments table to submit a reverification request.${reminders.length ? `\n\nLatest reminder: "${reminders[0].message}"` : ''}`;
    }

    if (q.includes('application') || q.includes('status') || q.includes('track') || q.includes('reject')) {
      if (pendingApps.length === 0 && rejectedApps.length === 0) {
        return `You have no pending or rejected applications right now across your ${instruments.length} registered instrument(s).`;
      }
      const activeLines = pendingApps.map(
        (a) => `• **${a.appNumber}** (${a.instrumentId?.serialNumber}): currently **${a.status}**`
      );
      const rejLines = rejectedApps.map(
        (a) => `• **${a.appNumber}** (${a.instrumentId?.serialNumber}): **rejected** — ${a.rejectionNotes || 'Review officer notes'}`
      );
      return `Here is your live application summary:\n${[...activeLines, ...rejLines].join('\n')}`;
    }

    if (q.includes('instrument') || q.includes('device') || q.includes('summary') || q.includes('my ')) {
      return `You currently have **${instruments.length}** registered instrument(s), **${pendingApps.length}** active application(s), and **${certs.length}** certificate(s) (${expiring.length} expiring soon or expired).`;
    }
  }

  if ((scoped.role === 'officer' || scoped.role === 'lab') && scoped.data) {
    const { pending, completed } = scoped.data;
    if (q.includes('queue') || q.includes('pending') || q.includes('assign') || q.includes('visit') || q.includes('my ')) {
      if (pending.length === 0) {
        return `Your pending inspection queue is clear! You have completed **${completed.length}** inspection(s).`;
      }
      const lines = pending.map(
        (a) =>
          `• **${a.appNumber}** — ${a.instrumentId?.manufacturer} ${a.instrumentId?.model} (SN: \`${a.instrumentId?.serialNumber}\`) at ${a.instrumentId?.location}`
      );
      return `You have **${pending.length}** pending inspection(s):\n${lines.join('\n')}\n\nSelect any item from the Assigned Queue on the left to record zero error, repeatability, MPE checks, and mandatory photographs.`;
    }
    if (q.includes('photo') || q.includes('evidence') || q.includes('mandatory')) {
      return 'Every inspection requires at least **1 timestamped photograph** (showing the device, serial plate, and seal) along with Zero Error, Repeatability, MPE Limit, Measured Error, and a PASS/FAIL verdict. Only one inspection record is permitted per application (1:1 constraint).';
    }
  }

  if (scoped.role === 'admin' && scoped.data) {
    const { totalInstruments, submittedApps, inspectedApps, certs, officers, expiredCount, expiringCount } = scoped.data;
    if (
      q.includes('summary') ||
      q.includes('status') ||
      q.includes('queue') ||
      q.includes('assign') ||
      q.includes('approv') ||
      q.includes('expir') ||
      q.includes('directorate')
    ) {
      return (
        `**Directorate Live Snapshot:**\n` +
        `• Registered instruments: **${totalInstruments}**\n` +
        `• Applications awaiting officer/lab assignment (\`submitted\`): **${submittedApps.length}**\n` +
        `• Applications awaiting final approval (\`inspected\`): **${inspectedApps.length}**\n` +
        `• Certificates: **${certs.length}** total (**${expiringCount}** expiring ≤30d, **${expiredCount}** expired)\n` +
        `• Active field officers & labs: **${officers.length}**`
      );
    }
  }

  // Domain knowledge fallback matching (word-boundary safe so 'mpe' does not match 'tamper')
  let bestEntry = null;
  let bestScore = 0;
  for (const entry of DOMAIN_KNOWLEDGE) {
    const score = entry.keywords.reduce((acc, kw) => {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}`, 'i').test(q) ? acc + 1 : acc;
    }, 0);
    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }
  if (bestEntry) {
    return bestEntry.answer;
  }

  return (
    `I'm **MetriVerify AI**, your Legal Metrology compliance assistant.\n` +
    `Current context: ${scoped.contextText}\n\n` +
    `Try asking about:\n` +
    scoped.suggestions.map((s) => `• ${s}`).join('\n')
  );
}

async function tryExternalLlm(message, scoped) {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) return null;

  const systemInstruction =
    `You are MetriVerify AI, an assistant for India's Legal Metrology Act 2009 verification platform. ` +
    `Answer concisely and accurately using ONLY the user's scoped live context below and standard legal metrology rules. ` +
    `Never invent certificate numbers or data not present in the context.\n\n` +
    `Scoped Context: ${scoped.contextText}`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: message }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 350 },
      }),
    }
  );
  if (!res.ok) return null;
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  return text || null;
}

export async function generateChatResponse({ message, user }) {
  const scoped = await buildRoleScopedSummary(user);
  let reply = null;

  try {
    reply = await tryExternalLlm(message, scoped);
  } catch {
    reply = null;
  }

  const mode = reply ? 'llm' : 'built-in';
  if (!reply) {
    reply = generateDeterministicReply(message, scoped);
  }

  return {
    reply,
    mode,
    role: scoped.role,
    suggestions: scoped.suggestions,
  };
}

export async function getChatContextSuggestions(user) {
  const scoped = await buildRoleScopedSummary(user);
  return {
    role: scoped.role,
    suggestions: scoped.suggestions,
  };
}
