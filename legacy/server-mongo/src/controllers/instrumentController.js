import { Instrument } from '../models/Instrument.js';

export async function createInstrument(req, res, next) {
  try {
    const {
      type,
      manufacturer,
      model,
      serialNumber,
      capacity,
      accuracyClass,
      location,
      jurisdiction,
      calibrationParams,
    } = req.body;

    if (!type || !manufacturer || !model || !serialNumber || !capacity || !location) {
      return res.status(400).json({
        error: 'type, manufacturer, model, serialNumber, capacity, and location are required',
      });
    }

    // BOLA protection: ownerId is always taken from verified JWT, never req.body
    const instrument = await Instrument.create({
      ownerId: req.user.id,
      type,
      manufacturer,
      model,
      serialNumber: serialNumber.trim(),
      capacity,
      accuracyClass: accuracyClass || 'Class III',
      location,
      jurisdiction: jurisdiction || req.user.jurisdiction || 'Jalandhar-Central',
      calibrationParams: calibrationParams || {},
      status: 'registered',
    });

    return res.status(201).json({ instrument });
  } catch (err) {
    next(err);
  }
}

export async function listInstruments(req, res, next) {
  try {
    const filter = {};
    // BOLA: Merchants can only ever query their own instruments
    if (req.user.role === 'merchant') {
      filter.ownerId = req.user.id;
    } else if (req.query.jurisdiction) {
      filter.jurisdiction = req.query.jurisdiction;
    }

    if (req.query.status) {
      filter.status = req.query.status;
    }

    const instruments = await Instrument.find(filter)
      .populate('ownerId', 'name email phone jurisdiction organization')
      .sort({ createdAt: -1 })
      .lean();

    return res.json({ instruments });
  } catch (err) {
    next(err);
  }
}

export async function getInstrumentById(req, res, next) {
  try {
    const instrument = await Instrument.findById(req.params.id)
      .populate('ownerId', 'name email phone jurisdiction organization')
      .lean();

    if (!instrument) {
      return res.status(404).json({ error: 'Instrument not found' });
    }

    if (
      req.user.role === 'merchant' &&
      instrument.ownerId._id.toString() !== req.user.id
    ) {
      return res.status(403).json({ error: 'Access denied' });
    }

    return res.json({ instrument });
  } catch (err) {
    next(err);
  }
}
