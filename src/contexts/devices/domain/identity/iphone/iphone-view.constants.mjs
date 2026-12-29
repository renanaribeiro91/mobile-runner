// @ts-check
/** The iOS whose developer services show the screen and take the finger: they come in the developer image of Xcode 27, and older systems never send the picture (github.com/doronz88/pymobiledevice3/pull/2154). Reports on their touch disagree: go-ios/pull/835 saw it dropped with no error, so it is not offered unproven. */
export const DIRECT_FROM = 27;
