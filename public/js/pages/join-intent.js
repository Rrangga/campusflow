/** Kode kelas di alamat dan niat bergabung yang harus selamat melewati login (per tab). */
const KEY = 'cf_join';

/** Kode dari `#join/KODE`, atau ''. */
export const joinCode = () => /^#join\/([A-Za-z0-9]{1,20})/.exec(location.hash)?.[1].toUpperCase() ?? '';

export const intent = {
  get: () => sessionStorage.getItem(KEY) ?? '',
  set: (code) => sessionStorage.setItem(KEY, code),
  take() {
    const code = this.get();
    sessionStorage.removeItem(KEY);
    return code;
  },
};
