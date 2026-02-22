const Joi = require('joi');

const schemas = {
    register: Joi.object({
        // Permitem litere, cifre, underscore, minim 3 caractere
        username: Joi.string().min(3).max(30).required(),
        email: Joi.string().email().required(),
        // Parola minim 4 caractere (era probabil 6 sau 8 înainte)
        password: Joi.string().min(4).required()
    }),
    
    login: Joi.object({
        username: Joi.string().required(),
        password: Joi.string().required()
    })
};

class AuthValidator {
    static validate(type, data) {
        const schema = schemas[type];
        if (!schema) {
            return { valid: false, message: 'Schema de validare inexistentă.' };
        }

        const { error, value } = schema.validate(data);
        if (error) {
            // Trimitem mesajul clar de eroare
            return { valid: false, message: error.details[0].message };
        }
        return { valid: true, value };
    }
}

module.exports = AuthValidator;