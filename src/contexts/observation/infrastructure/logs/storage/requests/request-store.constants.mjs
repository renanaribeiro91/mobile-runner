export const ID = /^[0-9a-z]{9}-[0-9a-z]{1,4}$/;
export const TEXT_TYPE = /^text\/|json|xml|javascript|ecmascript|x-www-form-urlencoded|svg|graphql|yaml|csv/i;
/** Above this a JSON body is shown as it arrived: parsing and re-indenting it would hold the core. */
export const FORMAT_LIMIT = 2 * 1024 * 1024;
