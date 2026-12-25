import Ajv from 'ajv';

const ajv = new Ajv();

export const compile = schema => ajv.compile(schema);
