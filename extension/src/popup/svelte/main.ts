import { mount } from "svelte";
import App from "./App.svelte";
import { boot } from "./boot";

mount(App, { target: document.body });
void boot();
