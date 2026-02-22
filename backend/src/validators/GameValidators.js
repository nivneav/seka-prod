const Joi = require('joi');

const joinRoomSchema = Joi.object({
    roomId: Joi.alternatives().try(Joi.string(), Joi.number()).required(),
    username: Joi.string().required(),
    userId: Joi.number().optional(), // ACCEPTĂM ID-ul REAL
    avatar: Joi.string().optional().allow(null, ''),
    chips: Joi.number().optional()
}).unknown(true); // Ignorăm orice altceva trimite frontend-ul

const actionSchema = Joi.object({
    roomId: Joi.alternatives().try(Joi.string(), Joi.number()).required(),
    action: Joi.string().required(),
    amount: Joi.number().optional(),
    vote: Joi.string().optional()
}).unknown(true);

const chatSchema = Joi.object({
    roomId: Joi.alternatives().try(Joi.string(), Joi.number()).required(),
    message: Joi.string().required()
}).unknown(true);

module.exports = {
    joinRoomSchema,
    actionSchema,
    chatSchema
};