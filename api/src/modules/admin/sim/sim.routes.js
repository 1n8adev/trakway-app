const express = require('express');
const validate = require('../../../middlewares/validate');
const simValidation = require('./sim.validation');
const simController = require('./sim.controller');

// Mounted at /api/admin/sims (admin JWT + 'sims' permission — see admin.routes.js).
// SIMs are put into devices on the order's SIM Info tab (PUT /api/admin/orders/:id/sims).
const router = express.Router();
const body = simValidation.normalize;

router.get('/', simController.list);
router.get('/summary', simController.summary); // before /:id
router.post('/', body, validate(simValidation.create), simController.create);
router.post('/recharge', body, validate(simValidation.rechargeMany), simController.rechargeMany); // before /:id
router.get('/:id', simController.getById);
router.put('/:id', body, validate(simValidation.update), simController.update);
router.post('/:id/recharge', body, validate(simValidation.recharge), simController.recharge);
router.patch('/:id/block', body, validate(simValidation.block), simController.block);
router.delete('/:id', simController.remove);

module.exports = router;
