// reusable middleware guard that rejects unauthenticated requests with `401 Unauthorized`

function requireAuth(req, res, next) {
    if (!req.session || !req.session.userId) {

        return res.status(401).json({
            error: 'Unauthorized Login required!'
        })
    }
    next();
}

module.exports = { requireAuth };
