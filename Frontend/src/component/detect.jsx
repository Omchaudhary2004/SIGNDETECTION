import React, { useRef } from "react";
import Webcam from "react-webcam";
import axios from "axios";

export default function Camera() {

const webcamRef = useRef(null);

const capture = async () => {

const imageSrc = webcamRef.current.getScreenshot();

const blob = await fetch(imageSrc).then(res => res.blob());

const formData = new FormData();

formData.append("file", blob);

const res = await axios.post(
"http://localhost:8000/detect",
formData
);

console.log(res.data);

};

return (

<div>

<Webcam
ref={webcamRef}
screenshotFormat="image/jpeg"
/>

<button onClick={capture}>

Detect

</button>

</div>

);

}
