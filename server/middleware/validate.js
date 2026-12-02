function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse({
      body: req.body ?? {},
      query: req.query,
      params: req.params,
    });
    if (!result.success) {
      const message = result.error.issues[0]?.message || 'Please check the submitted information.';
      return res.status(400).json({ message });
    }

    req.validated = result.data;
    next();
  };
}

module.exports = validate;
