#include "playfair.h"
static unsigned char message[164], cipher[72], key[16];
__attribute__((export_name("message"))) unsigned char *message_at(void) { return message; }
__attribute__((export_name("cipher"))) unsigned char *cipher_at(void) { return cipher; }
__attribute__((export_name("key"))) unsigned char *key_at(void) { return key; }
__attribute__((export_name("decrypt"))) void unwrap(void) { playfair_decrypt(message, cipher, key); }
