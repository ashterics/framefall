<img src="./docs/demo.gif" alt="A laptop shows four large, changing QR codes. A phone films them, and its coloured tiles fill in until it says: Your file is here." width="100%">

# Framefall

**Send a file from one device to another using only a screen and a camera.**

One device shows a fast-changing pattern of QR codes. The other films it and rebuilds the file. There is no cable, no upload and no account, and the file never goes over a network. It is encrypted before it reaches the screen.

**[Open Framefall](https://ashterics.github.io/framefall/)** on both devices. It runs in the browser, so there is nothing to install.

> [!WARNING]
> The pattern flashes quickly while a file is being sent. This can trigger seizures in people with photosensitive epilepsy. The animation above is slowed down.

## Send a file

1. **On the receiving device,** tap **Receive a file** and allow the camera. It shows a code, such as `K7QM R4XT PH2C`.
2. **On the sending device,** choose the file, type the code and press **Start sending**.
3. **Point the camera at the pattern** so that it fills most of the picture. Hold it there until all the tiles are filled in.
4. **On the receiving device,** tap **Save file**. Then press **Stop** on the other one.

There is nothing to set. Framefall chooses the speed, and slows down by itself if the camera has trouble.

## How fast is it?

**In practice:** a MacBook Air sent a 3.9 MB video to an iPhone in about 22 seconds, or 180 KB/s.

**In theory:** these are the highest speeds the pattern can carry, if the camera takes 60 pictures per second and reads every code. Real transfers are slower.

| Sending screen | Top speed | 10 MB file |
|---|---|---|
| Computer, 100 Hz or more | 346 KB/s | 29 seconds |
| Computer, 60 Hz | 230 KB/s | 43 seconds |
| Phone | 173 KB/s | 58 seconds |

For the best speed:

- Receive on a phone if you can. Many laptop cameras take fewer pictures per second.
- Hold it still, and close enough that the pattern fills most of the picture.
- Turn up the brightness of the sending screen and avoid reflections.

## Is it private?

- **The file goes from screen to camera, and nowhere else.** You need the internet to open Framefall the first time. After that, it also opens offline.
- **Filming the pattern is not enough to open the file.** That also takes the code, which is not on the screen while the pattern plays. Each visit to the Receive screen makes a new one.
- **Keep the code private.** Anyone who sees it, on either device, and films the pattern can open the file.
- **The approximate size of the file is visible** to anyone who films the pattern.

The file is encrypted with AES-256-GCM, using the browser's own cryptography. The key comes from the code through PBKDF2 with 600,000 rounds. The design has not been reviewed by an outside security expert.

## Limits

- One file at a time, up to 10 MB.
- The receiving device needs a camera, and the sending device needs a screen.
- Reloading the page while receiving starts the transfer over with a new code.

## How it works

1. The file is compressed if that makes it smaller, then encrypted and cut into small blocks.
2. Each QR code carries mixes of several blocks (a fountain code). The receiver doesn't need every code, only enough of them, so a blurred or missed picture costs a little time and never the file.
3. Computers show four codes at once and phones show one. The code you type also tells the sender how much the camera can read.
4. When enough mixes have arrived, the receiver works out the blocks, decrypts the file and checks that nothing changed.

Framefall is built with [Astro](https://astro.build) and plain JavaScript. It draws QR codes with [uqr](https://github.com/unjs/uqr) and reads them with [zxing-wasm](https://github.com/Sec-ant/zxing-wasm).

### Run it yourself

You need Node 22.23.4 or newer.

```bash
npm install
npm run dev
```

Open the Network address it prints on both devices, with `/framefall/` at the end. Your browser warns about the certificate, because it was made on your own computer. `npm test` runs the tests.

## License

You can use Framefall for free, for personal or paid work. You can read the code and run it unchanged for yourself. To change it, share copies or build something from it, [ask us first](https://ashteric.com/contact/). Don't use it for anything illegal, or to take or send files you have no right to. See [LICENSE](LICENSE) for the full terms.

Made by [ashteric](https://ashteric.com).
