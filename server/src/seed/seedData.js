import bcrypt from 'bcryptjs';
import { config } from '../config/env.js';
import { User } from '../models/User.js';
import { Instrument } from '../models/Instrument.js';
import { Application } from '../models/Application.js';
import { Inspection } from '../models/Inspection.js';
import { Certificate } from '../models/Certificate.js';
import { buildVerifyRelativeUrl, signCertificatePayload } from '../services/cryptoService.js';
import { runExpirySweep } from '../services/expiryService.js';

// Tiny 1x1 valid PNG data URL for seeded sample inspections
const SAMPLE_PHOTO_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

export async function seedDatabaseIfEmpty() {
  const userCount = await User.countDocuments();
  if (userCount > 0) return { seeded: false };

  const passwordHash = await bcrypt.hash('MetriVerify@2026', config.bcryptCost);

  const [merchant1, merchant2, officer1, officer2, lab1, admin1] = await User.create([
    {
      name: 'Rajesh Sharma (Sharma Fuel & Agro)',
      email: 'merchant@metriverify.in',
      passwordHash,
      role: 'merchant',
      phone: '+91-9876500001',
      jurisdiction: 'Jalandhar-Central',
      organization: 'Sharma Fuel & Agro Traders',
    },
    {
      name: 'Gurpreet Kaur (Doaba Weighbridge)',
      email: 'merchant2@metriverify.in',
      passwordHash,
      role: 'merchant',
      phone: '+91-9876500002',
      jurisdiction: 'Jalandhar-South',
      organization: 'Doaba Weighbridge Co.',
    },
    {
      name: 'Vikram Singh (LMO)',
      email: 'officer@metriverify.in',
      passwordHash,
      role: 'officer',
      phone: '+91-9876500003',
      jurisdiction: 'Jalandhar-Central',
      organization: 'Dept. of Legal Metrology, Punjab',
    },
    {
      name: 'Meena Kumari (LMO)',
      email: 'officer2@metriverify.in',
      passwordHash,
      role: 'officer',
      phone: '+91-9876500004',
      jurisdiction: 'Jalandhar-South',
      organization: 'Dept. of Legal Metrology, Punjab',
    },
    {
      name: 'NABL Accredited Metrology Lab',
      email: 'lab@metriverify.in',
      passwordHash,
      role: 'lab',
      phone: '+91-9876500005',
      jurisdiction: 'Jalandhar-Central',
      organization: 'Punjab State Calibration & Test Centre',
    },
    {
      name: 'Controller Admin (State Directorate)',
      email: 'admin@metriverify.in',
      passwordHash,
      role: 'admin',
      phone: '+91-9876500006',
      jurisdiction: 'Jalandhar-Central',
      organization: 'Directorate of Legal Metrology',
    },
  ]);

  const instruments = await Instrument.create([
    {
      ownerId: merchant1._id,
      type: 'fuel_dispenser',
      manufacturer: 'Gilbarco Veeder-Root',
      model: 'Encore 500S',
      serialNumber: 'GVR-JAL-2026-001',
      capacity: '50 L/min',
      accuracyClass: 'Class 0.5',
      location: 'GT Road Petrol Pump, Jalandhar',
      jurisdiction: 'Jalandhar-Central',
      status: 'verified',
    },
    {
      ownerId: merchant1._id,
      type: 'weighing_scale',
      manufacturer: 'Avery India',
      model: 'HL-3000',
      serialNumber: 'AVR-JAL-2026-002',
      capacity: '300 kg',
      accuracyClass: 'Class III',
      location: 'Mandi Yard Stall #14, Jalandhar',
      jurisdiction: 'Jalandhar-Central',
      status: 'expiring_soon',
    },
    {
      ownerId: merchant1._id,
      type: 'bench_balance',
      manufacturer: 'Essae-Teraoka',
      model: 'DS-252',
      serialNumber: 'ESS-JAL-2026-003',
      capacity: '30 kg',
      accuracyClass: 'Class III',
      location: 'Model Town Retail Counter, Jalandhar',
      jurisdiction: 'Jalandhar-Central',
      status: 'pending_verification',
    },
    {
      ownerId: merchant1._id,
      type: 'weighing_scale',
      manufacturer: 'Mettler Toledo',
      model: 'BBA231',
      serialNumber: 'MTL-JAL-2026-004',
      capacity: '150 kg',
      accuracyClass: 'Class III',
      location: 'Phagwara Gate Wholesale Depot',
      jurisdiction: 'Jalandhar-Central',
      status: 'pending_verification',
    },
    {
      ownerId: merchant2._id,
      type: 'weighbridge',
      manufacturer: 'Tulsi Weigh Solutions',
      model: 'TW-80T-Pitless',
      serialNumber: 'TWS-JAL-2025-009',
      capacity: '80 Tonnes',
      accuracyClass: 'Class III',
      location: 'NH-44 Bypass, Jalandhar-South',
      jurisdiction: 'Jalandhar-South',
      status: 'expired',
    },
    {
      ownerId: merchant1._id,
      type: 'flow_meter',
      manufacturer: 'Endress+Hauser',
      model: 'Promass F300',
      serialNumber: 'EHS-JAL-2026-011',
      capacity: '200 L/min',
      accuracyClass: 'Class 0.5',
      location: 'Focal Point Industrial Unit 4, Jalandhar',
      jurisdiction: 'Jalandhar-Central',
      status: 'pending_verification',
    },
    {
      ownerId: merchant1._id,
      type: 'bench_balance',
      manufacturer: 'Sartorius',
      model: 'Entris II BCE',
      serialNumber: 'SRT-JAL-2026-012',
      capacity: '5 kg',
      accuracyClass: 'Class II',
      location: 'Jewellery Bazaar Counter #2, Jalandhar',
      jurisdiction: 'Jalandhar-Central',
      status: 'pending_verification',
    },
  ]);

  // 1. Approved + Valid certificate (using k1 legacy key to demonstrate key rotation!)
  const appValid = await Application.create({
    appNumber: 'APP-2026-10001',
    instrumentId: instruments[0]._id,
    applicantId: merchant1._id,
    verificationType: 'periodic',
    jurisdiction: 'Jalandhar-Central',
    assignedOfficer: officer1._id,
    assignedAt: new Date(Date.now() - 5 * 86400000),
    status: 'approved',
  });

  const inspValid = await Inspection.create({
    applicationId: appValid._id,
    officerId: officer1._id,
    observations: {
      zeroError: '0.00 mL',
      repeatability: '±2 mL over 5L measure',
      eccentricLoading: 'N/A (Volumetric dispenser)',
      mpeLimit: '±25 mL per 5L',
      measuredError: '+4 mL per 5L',
      referenceMassesUsed: '5L & 20L Certified Prover Measures',
      sealNumber: 'PB-LM-88412',
      notes: 'Dispensing nozzle sealed and calibrated within MPE.',
    },
    result: 'PASS',
    photos: [{ filename: 'dispenser-seal.png', dataUrl: SAMPLE_PHOTO_DATA_URL, caption: 'Sealed totalizer' }],
    inspectionDate: new Date(Date.now() - 4 * 86400000),
  });

  const validExpiry = new Date(Date.now() + 240 * 86400000);
  const validSig = signCertificatePayload({
    certNumber: 'MV-CERT-2026-100001',
    serialNumber: instruments[0].serialNumber,
    expiryDate: validExpiry,
    keyId: 'k1',
  });

  await Certificate.create({
    certNumber: 'MV-CERT-2026-100001',
    instrumentId: instruments[0]._id,
    applicationId: appValid._id,
    inspectionId: inspValid._id,
    ownerId: merchant1._id,
    issueDate: new Date(Date.now() - 125 * 86400000),
    expiryDate: validExpiry,
    keyId: 'k1',
    qrPayload: `${config.publicVerifyBaseUrl}${buildVerifyRelativeUrl({
      certNumber: 'MV-CERT-2026-100001',
      sig: validSig.tag,
      keyId: 'k1',
    })}`,
    pdfUrl: '/api/certificates/MV-CERT-2026-100001/pdf',
    status: 'VALID',
    instrumentSnapshot: {
      type: instruments[0].type,
      manufacturer: instruments[0].manufacturer,
      model: instruments[0].model,
      serialNumber: instruments[0].serialNumber,
      capacity: instruments[0].capacity,
      accuracyClass: instruments[0].accuracyClass,
      location: instruments[0].location,
      jurisdiction: instruments[0].jurisdiction,
    },
    merchantSnapshot: { name: merchant1.name, organization: merchant1.organization },
  });

  // 2. Expiring Soon (12 days left)
  const appSoon = await Application.create({
    appNumber: 'APP-2025-90012',
    instrumentId: instruments[1]._id,
    applicantId: merchant1._id,
    verificationType: 'periodic',
    jurisdiction: 'Jalandhar-Central',
    assignedOfficer: officer1._id,
    assignedAt: new Date(Date.now() - 355 * 86400000),
    status: 'approved',
  });
  const inspSoon = await Inspection.create({
    applicationId: appSoon._id,
    officerId: officer1._id,
    observations: {
      zeroError: '0 g',
      repeatability: '±10 g',
      eccentricLoading: '±15 g across corners',
      mpeLimit: '±50 g',
      measuredError: '10 g',
      referenceMassesUsed: '100 kg M1 cast iron weights',
      sealNumber: 'PB-LM-77102',
      notes: 'Passed annual verification.',
    },
    result: 'PASS',
    photos: [{ filename: 'scale-platter.png', dataUrl: SAMPLE_PHOTO_DATA_URL, caption: 'Scale inspection' }],
    inspectionDate: new Date(Date.now() - 353 * 86400000),
  });
  const soonExpiry = new Date(Date.now() + 12 * 86400000);
  const soonSig = signCertificatePayload({
    certNumber: 'MV-CERT-2025-900012',
    serialNumber: instruments[1].serialNumber,
    expiryDate: soonExpiry,
    keyId: 'k2',
  });
  await Certificate.create({
    certNumber: 'MV-CERT-2025-900012',
    instrumentId: instruments[1]._id,
    applicationId: appSoon._id,
    inspectionId: inspSoon._id,
    ownerId: merchant1._id,
    issueDate: new Date(Date.now() - 353 * 86400000),
    expiryDate: soonExpiry,
    keyId: 'k2',
    qrPayload: `${config.publicVerifyBaseUrl}${buildVerifyRelativeUrl({
      certNumber: 'MV-CERT-2025-900012',
      sig: soonSig.tag,
      keyId: 'k2',
    })}`,
    pdfUrl: '/api/certificates/MV-CERT-2025-900012/pdf',
    status: 'VALID', // Will be transitioned to EXPIRING_SOON by runExpirySweep below
  });

  // 3. Expired certificate (weighbridge)
  const appExpired = await Application.create({
    appNumber: 'APP-2025-80005',
    instrumentId: instruments[4]._id,
    applicantId: merchant2._id,
    verificationType: 'periodic',
    jurisdiction: 'Jalandhar-South',
    assignedOfficer: officer2._id,
    assignedAt: new Date(Date.now() - 375 * 86400000),
    status: 'approved',
  });
  const inspExpired = await Inspection.create({
    applicationId: appExpired._id,
    officerId: officer2._id,
    observations: {
      zeroError: '0 kg',
      repeatability: '±10 kg',
      eccentricLoading: '±20 kg',
      mpeLimit: '±40 kg',
      measuredError: '15 kg',
      referenceMassesUsed: '20 Tonne weighbridge test truck',
      sealNumber: 'PB-LM-66120',
      notes: 'Annual weighbridge test.',
    },
    result: 'PASS',
    photos: [{ filename: 'weighbridge.png', dataUrl: SAMPLE_PHOTO_DATA_URL, caption: 'Weighbridge test' }],
    inspectionDate: new Date(Date.now() - 372 * 86400000),
  });
  const expiredDate = new Date(Date.now() - 7 * 86400000);
  const expSig = signCertificatePayload({
    certNumber: 'MV-CERT-2025-800005',
    serialNumber: instruments[4].serialNumber,
    expiryDate: expiredDate,
    keyId: 'k1',
  });
  await Certificate.create({
    certNumber: 'MV-CERT-2025-800005',
    instrumentId: instruments[4]._id,
    applicationId: appExpired._id,
    inspectionId: inspExpired._id,
    ownerId: merchant2._id,
    issueDate: new Date(Date.now() - 372 * 86400000),
    expiryDate: expiredDate,
    keyId: 'k1',
    qrPayload: `${config.publicVerifyBaseUrl}${buildVerifyRelativeUrl({
      certNumber: 'MV-CERT-2025-800005',
      sig: expSig.tag,
      keyId: 'k1',
    })}`,
    pdfUrl: '/api/certificates/MV-CERT-2025-800005/pdf',
    status: 'VALID', // Will be transitioned to EXPIRED by runExpirySweep below
  });

  // 4. Assigned application waiting for Officer/Lab inspection
  await Application.create({
    appNumber: 'APP-2026-10042',
    instrumentId: instruments[2]._id,
    applicantId: merchant1._id,
    verificationType: 'initial',
    jurisdiction: 'Jalandhar-Central',
    assignedOfficer: officer1._id,
    assignedAt: new Date(Date.now() - 86400000),
    status: 'assigned',
    applicantNotes: 'Shop open 9 AM to 7 PM.',
  });

  // 5. Submitted application waiting in Admin queue for assignment
  await Application.create({
    appNumber: 'APP-2026-10043',
    instrumentId: instruments[3]._id,
    applicantId: merchant1._id,
    verificationType: 'lab_calibration',
    jurisdiction: 'Jalandhar-Central',
    status: 'submitted',
    applicantNotes: 'Requesting NABL lab calibration before festive season.',
  });

  // 6. Inspected (PASS) application ready for Admin / Inspector Verification (Approve or Reject)
  const appInspected = await Application.create({
    appNumber: 'APP-2026-10044',
    instrumentId: instruments[5]._id,
    applicantId: merchant1._id,
    verificationType: 'initial',
    jurisdiction: 'Jalandhar-Central',
    assignedOfficer: officer1._id,
    assignedAt: new Date(Date.now() - 2 * 86400000),
    status: 'inspected',
    applicantNotes: 'New commercial flow meter commissioning.',
  });

  await Inspection.create({
    applicationId: appInspected._id,
    officerId: officer1._id,
    observations: {
      zeroError: '0.00 L/min',
      repeatability: '±0.12% over 50 L',
      eccentricLoading: 'N/A (Inline flow meter)',
      mpeLimit: '±0.50%',
      measuredError: '+0.18%',
      referenceMassesUsed: '50L Master Volumetric Prover Tank',
      sealNumber: 'PB-LM-91004',
      notes: 'Inline flow meter passed all calibration checks; ready for certificate approval.',
    },
    result: 'PASS',
    photos: [
      {
        filename: 'flowmeter-seal.png',
        dataUrl: SAMPLE_PHOTO_DATA_URL,
        caption: 'Flow meter body & security seal',
      },
    ],
    inspectionDate: new Date(Date.now() - 86400000),
  });

  // 7. Assigned to Accredited Lab for precision bench calibration
  await Application.create({
    appNumber: 'APP-2026-10045',
    instrumentId: instruments[6]._id,
    applicantId: merchant1._id,
    verificationType: 'lab_calibration',
    jurisdiction: 'Jalandhar-Central',
    assignedOfficer: lab1._id,
    assignedAt: new Date(Date.now() - 43200000),
    status: 'assigned',
    applicantNotes: 'Class II bullion balance verification.',
  });

  // Run initial expiry sweep so EXPIRING_SOON, EXPIRED, and ReminderLogs are populated
  await runExpirySweep(new Date());

  return { seeded: true, adminEmail: admin1.email, labEmail: lab1.email };
}
