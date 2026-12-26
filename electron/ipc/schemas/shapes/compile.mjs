import Ajv from 'ajv';

const ajv = new Ajv();

/** A validator that compiles its schema on the first payload: both processes import every schema at start and use few of them. */
export function compile(schema) {
  let compiled;
  const validate = payload => (compiled ??= ajv.compile(schema))(payload);
  validate.schema = schema;
  return validate;
}
