export declare const ADULT_CONFIRMATION_FIELD: 'adult_confirmed_at';
export declare const ADULT_CONFIRMATION_VERSION: number;
export declare const ADULT_CHECKBOX_LABEL: string;
export declare const ADULT_REQUIRED_MESSAGE: string;
export declare const ADULT_BANNER_TEXT: string;
export declare const ADULT_BANNER_BUTTON: string;
export declare const ADULT_UNDER_18_TEXT: string;
export declare function adultConfirmationMetadata(now?: Date): { adult_confirmed_at: string; adult_confirmation_version: number };
export declare function isAdultConfirmed(metadata: Record<string, unknown> | null | undefined): boolean;
