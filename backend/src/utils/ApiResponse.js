class ApiResponse {
    /**
     * Răspuns standard de succes
     */
    static success(data = null, message = 'Success') {
        return {
            success: true,
            message,
            data,
            timestamp: Date.now()
        };
    }

    /**
     * Răspuns standard de eroare
     */
    static error(message = 'Internal Server Error', code = 500, details = null) {
        return {
            success: false,
            message,
            errorCode: code,
            details,
            timestamp: Date.now()
        };
    }
}

module.exports = ApiResponse;